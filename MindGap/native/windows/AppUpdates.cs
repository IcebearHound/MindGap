using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MindGap;

// Only the native host chooses the feed, asset, destination and expected digest.
internal sealed class AppUpdates(Action<object> send, CancellationToken lifetime)
{
    const string Releases = "https://github.com/IcebearHound/MindGap/releases/";
    static readonly HttpClient Http = new(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false })
        { Timeout = Timeout.InfiniteTimeSpan };
    internal record Release(string Version, string Summary, long Size, string Digest);
    internal static string Current => typeof(Program).Assembly.GetName().Version!.ToString(3);
    internal static readonly string Jobs = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MindGap","Updates");
    Release? available;
    string? archive;
    CancellationTokenSource? active;
    bool downloading;

    internal static Release Parse(JsonElement root)
    {
        string version = root.GetProperty("version").GetString()!;
        var file = root.GetProperty("windows");
        long size = file.GetProperty("size").GetInt64();
        string digest = file.GetProperty("sha256").GetString()!;
        string summary = root.GetProperty("summary").GetString()!;
        if (root.GetProperty("schema").GetInt32()!=1 || !Version.TryParse(version,out var v) ||
            v.Build<0 || v.Revision!=-1 || version!=v.ToString(3) ||
            size is <=0 or >536870912 || !Regex.IsMatch(digest,@"\A[0-9a-f]{64}\z") ||
            string.IsNullOrWhiteSpace(summary) || summary.Length>600)
            throw new InvalidDataException();
        return new(version,summary,size,digest);
    }

    internal static bool Trusted(Uri url) => url.Scheme=="https" && url.IsDefaultPort && url.UserInfo=="" &&
        url.Host is "github.com" or "release-assets.githubusercontent.com" or "objects.githubusercontent.com";

    static async Task<HttpResponseMessage> Open(string path, CancellationToken token)
    {
        var uri = new Uri(Releases+path);
        for (int hop=0; hop<6 && Trusted(uri); hop++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get,uri);
            request.Headers.UserAgent.ParseAdd("MindGap/"+Current);
            request.Headers.CacheControl = new() { NoCache=true };
            var response = await Http.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,token);
            if (response.StatusCode==HttpStatusCode.OK) return response;
            using (response)
            {
                if ((int)response.StatusCode is not (301 or 302 or 303 or 307 or 308) ||
                    response.Headers.Location is not { } redirect) break;
                uri = new Uri(uri, redirect);
            }
        }
        throw new HttpRequestException();
    }

    async Task<object> Check(CancellationToken token)
    {
        using var response = await Open("latest/download/MindGap-update.json",token);
        await response.Content.LoadIntoBufferAsync(16384,token);
        using var document = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(token));
        var release = Parse(document.RootElement);
        available = Version.Parse(release.Version)>Version.Parse(Current) ? release : null;
        return new { current=Current, version=available?.Version, summary=release.Summary, size=release.Size };
    }

    async Task Download(Release release, CancellationToken token)
    {
        Directory.CreateDirectory(Jobs);
        var path = Path.Combine(Jobs,Guid.NewGuid().ToString("N")+".zip");
        try
        {
            using var response = await Open($"download/v{release.Version}/MindGap-Windows-x64-{release.Version}.zip",token);
            if (response.Content.Headers.ContentLength is long bytes && bytes!=release.Size)
                throw new InvalidDataException();
            await using var input = await response.Content.ReadAsStreamAsync(token);
            await using var output = new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None,65536,true);
            using var digest = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            byte[] buffer = new byte[131072];
            long count=0, last=-1;
            while (await input.ReadAsync(buffer,token) is int read && read>0)
            {
                count+=read;
                if (count>release.Size) throw new InvalidDataException();
                digest.AppendData(buffer,0,read);
                await output.WriteAsync(buffer.AsMemory(0,read),token);
                long percent=100*count/release.Size;
                if (percent>last)
                {
                    last=percent;
                    send(new { @event="update", data=new { percent } });
                }
            }
            token.ThrowIfCancellationRequested();
            if (count!=release.Size || Convert.ToHexStringLower(digest.GetHashAndReset())!=release.Digest)
                throw new InvalidDataException();
        }
        catch { File.Delete(path); throw; }
        archive=path;
    }

    public async Task<object> Run(string op, JsonElement data, Func<string,Task> install)
    {
        if (op=="update.cancel") { if (downloading) active?.Cancel(); return true; }
        if (op=="update.open")
        {
            Process.Start(new ProcessStartInfo(Releases+"latest") { UseShellExecute=true });
            return true;
        }
        if (active!=null) throw new InvalidOperationException("另一项更新操作正在进行。");
        using var request = CancellationTokenSource.CreateLinkedTokenSource(lifetime);
        active=request;
        request.CancelAfter(TimeSpan.FromSeconds(op=="update.check" ? 20 : 900));
        try
        {
            if (op=="update.check") return await Check(request.Token);
            if (available is not { } release || data.GetProperty("version").GetString()!=release.Version)
                throw new InvalidOperationException("请先重新检查更新。");
            if (op=="update.download")
            {
                downloading=true;
                await Download(release,request.Token);
            }
            else if (op=="update.install" && archive is { } zip)
            {
                string stage = await Task.Run(()=>UpdateFiles.Prepare(zip,release),request.Token);
                try
                {
                    request.Token.ThrowIfCancellationRequested();
                    await install(stage);
                }
                catch
                {
                    // No worker took ownership: keep the ZIP for retry, discard staging.
                    Directory.Delete(stage,true);
                    throw;
                }
            }
            else throw new InvalidOperationException("请重新下载更新包。");
            return true;
        }
        catch (InvalidOperationException) { throw; }
        catch (InvalidDataException) { throw new InvalidOperationException("更新包或清单校验失败，请重新检查更新。"); }
        catch (OperationCanceledException) { throw new InvalidOperationException("更新已取消或超时。"); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        { throw new InvalidOperationException("无法读写更新文件。请检查空间和目录权限，或从发布页手动升级。"); }
        catch (Exception) { throw new InvalidOperationException("无法获取更新，请检查网络或打开 GitHub 发布页。"); }
        finally { active=null; downloading=false; }
    }
}
