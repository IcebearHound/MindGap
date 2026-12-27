using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace MindGap;

internal static class ModelService
{
    static readonly HttpClient Client = new(new SocketsHttpHandler {
        AllowAutoRedirect=false, UseCookies=false, UseProxy=false, ConnectTimeout=TimeSpan.FromSeconds(12)
    }) { Timeout=TimeSpan.FromSeconds(180), MaxResponseContentBufferSize=512*1024 };

    static string Field(JsonElement data,string key,int limit)
    {
        var s=data.TryGetProperty(key,out var item) ? item.GetString()??"" : "";
        if(s.Length>limit || s.Any(c=>c<'!' || c>'~')) throw new ArgumentException();
        return s;
    }

    public static async Task<object> Post(JsonElement data,CancellationToken token)
    {
        try
        {
            var url=new Uri(Field(data,"url",512),UriKind.Absolute);
            if((url.Scheme!="https" && !(url.Scheme=="http" && url.Host=="127.0.0.1")) ||
               url.Host=="" || url.UserInfo!="" || url.Query!="" || url.Fragment!="")
                throw new ArgumentException();
            var body=data.GetProperty("body");
            bool rpc=body.TryGetProperty("jsonrpc",out var jsonrpc) && jsonrpc.GetString()=="2.0";
            if(rpc ? body.GetProperty("method").GetString() is not ("initialize" or "notifications/initialized" or "tools/list" or "tools/call")
                   : !url.AbsolutePath.EndsWith("/chat/completions",StringComparison.Ordinal) ||
                     body.GetProperty("messages").ValueKind!=JsonValueKind.Array)
                throw new ArgumentException();
            string text=body.GetRawText();
            if(Encoding.UTF8.GetByteCount(text)>128*1024)throw new ArgumentException();
            using var req=new HttpRequestMessage(HttpMethod.Post,url) {
                Content=new StringContent(text,Encoding.UTF8,"application/json")
            };
            req.Headers.Accept.ParseAdd(rpc?"application/json, text/event-stream":"application/json");
            string key=Field(data,"token",4096), session=Field(data,"session",512), version=Field(data,"version",10);
            if(key!="")req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",key);
            if(session!="")req.Headers.Add("Mcp-Session-Id",session);
            if(version!="") {
                if(version is not ("2025-11-25" or "2025-06-18"))throw new ArgumentException();
                req.Headers.Add("MCP-Protocol-Version",version);
            }
            using var reply=await Client.SendAsync(req,token);
            int status=(int)reply.StatusCode;
            if(status!=200)return new {status,body=""};
            return new {
                status, body=await reply.Content.ReadAsStringAsync(token),
                session=reply.Headers.TryGetValues("Mcp-Session-Id",out var values)?values.FirstOrDefault():null,
                sse=reply.Content.Headers.ContentType?.MediaType=="text/event-stream"
            };
        }
        catch(OperationCanceledException) when(token.IsCancellationRequested) {throw;}
        catch(Exception ex) when(ex is HttpRequestException or OperationCanceledException or IOException) {
            throw new InvalidOperationException("连接模型服务失败、等待超时或响应过大，请核对地址和服务状态。");
        }
        catch(Exception) {throw new InvalidOperationException("请核对模型服务地址和参数。");}
    }
}
