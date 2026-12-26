using System.Net.Http.Json;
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
         Timeout=TimeSpan.FromSeconds(100), MaxResponseContentBufferSize=4*1024*1024 };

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

    public static async Task<string> Generate(JsonElement data,CancellationToken token)
    {
        var model=data.GetProperty("model").GetString();
        if(string.IsNullOrEmpty(model)||!(await List(token)).Contains(model))
            throw new InvalidOperationException("未找到所选本地模型，请在学习画像中重新选择。");
        var system=data.GetProperty("system").GetString();
        var question=data.GetProperty("question").GetString();
        if(system?.Length>5000 || question?.Length>30000)throw new InvalidOperationException("输入超长，请缩小引用范围。");
        var messages=new[]{new {role="system",content=system},new {role="user",content=question}};
        using var reply=await Client.PostAsJsonAsync("chat",new{model,stream=false,messages,options=new{temperature=0.3,num_predict=900}},token);
        if(!reply.IsSuccessStatusCode) throw new InvalidOperationException("本地模型未能完成任务。请检查模型状态或切换到端侧导学。");
        var result=await reply.Content.ReadFromJsonAsync<JsonObject>(cancellationToken:token);
        var answer=result?["message"]?["content"]?.GetValue<string>()?.Trim();
        return !string.IsNullOrWhiteSpace(answer)?answer:throw new InvalidOperationException("本机模型没有返回正文。");
    }
}
