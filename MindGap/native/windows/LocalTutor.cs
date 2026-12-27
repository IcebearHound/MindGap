using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
namespace MindGap;

// No browser CORS exceptions, external relays or network discovery. The selected
// model is revalidated against the local registry immediately before each use.
internal static class LocalTutor
{
    static readonly HttpClient Client = new(new HttpClientHandler {
        AllowAutoRedirect=false, UseCookies=false, UseProxy=false
    }) { BaseAddress=new Uri("http://127.0.0.1:11434/api/"),
         Timeout=TimeSpan.FromSeconds(340), MaxResponseContentBufferSize=4*1024*1024 };

    public static async Task<string[]> List(CancellationToken token)
    {
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));
        var tags=await Client.GetFromJsonAsync<JsonObject>("tags",timeout.Token);
        return (tags?["models"]?.AsArray() ?? [])
            .Where(m=>m?["remote_host"]==null && m?["remote_model"]==null)
            .Select(m=>m?["name"]?.GetValue<string>()??"")
            .Where(n=>n.Length>0 && !n.Contains("cloud",StringComparison.OrdinalIgnoreCase))
            .ToArray();
    }

    // Older servers report only capabilities. If optional control discovery
    // fails, use the server's ordinary default rather than requiring an upgrade.
    static async Task<object?> Thinking(string model,bool reading,CancellationToken token)
    {
        using var probe=CancellationTokenSource.CreateLinkedTokenSource(token);
        probe.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            using var reply=await Client.PostAsJsonAsync("show",new{model},probe.Token);
            if(!reply.IsSuccessStatusCode) return null;
            var info=await reply.Content.ReadFromJsonAsync<JsonObject>(cancellationToken:probe.Token);
            if(info?["thinking"]?["values"] is JsonArray choices)
            {
                if(choices.Any(c=>c?.GetValueKind()==(reading?JsonValueKind.True:JsonValueKind.False)))
                    return reading;
                string[] levels=reading?["medium","low","high"]:["low","minimal"];
                return levels.FirstOrDefault(level=>choices.Any(c=>c?.GetValueKind()==JsonValueKind.String && c.GetValue<string>()==level));
            }
            if(info?["capabilities"] is JsonArray caps && caps.Any(c=>c?.GetValueKind()==JsonValueKind.String && c.GetValue<string>()=="thinking"))
            {
                if(model.Contains("gpt-oss",StringComparison.OrdinalIgnoreCase))return reading?"medium":"low";
                return reading;
            }
        }
        catch(OperationCanceledException) when(!token.IsCancellationRequested){}
        catch(Exception ex) when(ex is HttpRequestException or JsonException or InvalidOperationException){}
        return null;
    }

    const string Failure="本地模型未能完成任务。请检查模型状态或切换到端侧导学。";
    static void CheckResponse(HttpResponseMessage reply)
    {
        if(reply.IsSuccessStatusCode)return;
        // Never forward raw server diagnostics, file names or request bodies.
        throw new InvalidOperationException((int)reply.StatusCode>=500
            ? "Ollama 已响应，但未能完成推理。请留出可用内存，检查模型所在路径是否含中文或特殊字符。"
            : Failure);
    }
    const string Incomplete="研读结果不完整。请缩小问题或切换到端侧导学。";
    const int MaxContent=24000;

    // Only stage names cross the bridge while the model is running. Consume
    // newline-delimited records off the UI thread. Discard any non-answer
    // fields and never commit a cropped or disconnected response.
    static async Task<string> ReadLecture(object payload,IProgress<string> progress,CancellationToken token)
    {
        using var req=new HttpRequestMessage(HttpMethod.Post,"chat"){Content=JsonContent.Create(payload)};
        using var reply=await Client.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,token).ConfigureAwait(false);
        CheckResponse(reply);
        using var body=await reply.Content.ReadAsStreamAsync(token).ConfigureAwait(false);
        var answer=new StringBuilder();
        var bytes=new byte[256*1024];
        int used=0,total=0;
        bool started=false,writing=false;
        while(used<bytes.Length)
        {
            int count=await body.ReadAsync(bytes.AsMemory(used),token).ConfigureAwait(false);
            total+=count;
            if(total>8*1024*1024) break;
            int start=0;
            int stop=used+count;
            // Accept a final JSON line without the trailing newline on EOF.
            for(int i=used;i<stop || (count==0 && i==stop);i++)
            {
                if(i<stop && bytes[i]!='\n')continue;
                var line=bytes.AsMemory(start,i-start);
                start=i+1;
                if(line.IsEmpty || (line.Length==1 && line.Span[0]=='\r'))continue;
                using var doc=JsonDocument.Parse(line);
                var row=doc.RootElement;
                if(row.TryGetProperty("error",out _))throw new InvalidOperationException(Failure);
                if(!started){progress.Report("reading");started=true;}
                if(row.TryGetProperty("message",out var message) &&
                   message.TryGetProperty("content",out var field) && field.ValueKind==JsonValueKind.String)
                {
                    var part=field.GetString();
                    if(!writing && !string.IsNullOrWhiteSpace(part)){progress.Report("writing");writing=true;}
                    answer.Append(part);
                    if(answer.Length>MaxContent)throw new InvalidOperationException(Incomplete);
                }
                if(row.TryGetProperty("done",out var done) && done.ValueKind==JsonValueKind.True)
                {
                    if(row.TryGetProperty("done_reason",out var reason) && reason.GetString() is not (null or "stop"))
                        throw new InvalidOperationException(Incomplete);
                    token.ThrowIfCancellationRequested();
                    return Answer(answer.ToString());
                }
            }
            if(count==0)break;
            used=stop-start;
            if(start>0 && used>0) Buffer.BlockCopy(bytes,start,bytes,0,used);
        }
        throw new InvalidOperationException(Incomplete);
    }

    static string Answer(string? content)
    {
        // Some older templates embed a reasoning prefix in the content field.
        string text=content?.Trim()??"";
        int end=text.LastIndexOf("</think>",StringComparison.OrdinalIgnoreCase);
        if(end>=0) text=text[(end+8)..].Trim();
        if(text.Length==0 || text.Contains("<think>",StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("本机模型没有返回完整正文。请缩小问题重试。");
        return text;
    }

    public static async Task<string> Generate(JsonElement data,CancellationToken token,IProgress<string> progress)
    {
        var model=data.GetProperty("model").GetString();
        if(string.IsNullOrEmpty(model)||!(await List(token)).Contains(model))
            throw new InvalidOperationException("未找到所选本地模型，请在学习画像中重新选择。");
        var system=data.GetProperty("system").GetString();
        var question=data.GetProperty("question").GetString();
        if(system?.Length>5000 || question?.Length>30000)throw new InvalidOperationException("输入超长，请缩小引用范围。");
        var messages=new[]{new {role="system",content=system},new {role="user",content=question}};
        // Extra context is an explicit, per-question choice. Keep the original
        // request contract for ordinary questions, diary entries and supplements.
        bool reading = data.TryGetProperty("reading",out var option) && option.ValueKind==JsonValueKind.True;
        bool quick = reading && data.TryGetProperty("quick",out var pace) && pace.ValueKind==JsonValueKind.True;
        using var call=CancellationTokenSource.CreateLinkedTokenSource(token);
        call.CancelAfter(TimeSpan.FromSeconds(reading?330:100));
        object? think=await Thinking(model,reading && !quick,call.Token);
        bool deep=think is true or string;
        var payload=new Dictionary<string,object> {
            ["model"]=model, ["messages"]=messages, ["stream"]=reading,
            ["options"]=reading
                ? new { temperature=0.35, num_ctx=(quick || deep)?12288:8192, num_predict=deep?7600:1300, seed=1, presence_penalty=0.4 }
                : new { temperature=0.3, num_predict=900 }
        };
        if(think!=null)payload["think"]=think;
        if(reading)
        {
            try {return await ReadLecture(payload,progress,call.Token);}
            catch(Exception ex) when(ex is JsonException or IOException or HttpIOException)
            {throw new InvalidOperationException(Incomplete);}
        }
        using var reply=await Client.PostAsJsonAsync("chat",payload,call.Token);
        CheckResponse(reply);
        var result=await reply.Content.ReadFromJsonAsync<JsonObject>(cancellationToken:call.Token);
        return Answer(result?["message"]?["content"]?.GetValue<string>());
    }
}
