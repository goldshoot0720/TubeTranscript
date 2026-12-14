using System.Diagnostics;
using System.Net.Http.Json;
using System.Text.Json;

namespace TubeTranscript;

internal sealed class LocalService : IDisposable
{
    private Process? process;
    private readonly HttpClient client = new(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false })
    {
        Timeout = TimeSpan.FromSeconds(35)
    };

    public Uri PlayerUrl(string id) => new(client.BaseAddress!, $"?desktop=1#job={Uri.EscapeDataString(id)}");

    public async Task<JsonElement> StartAsync(CancellationToken token)
    {
        // The Windows single-file publish extracts both the app assembly and its service.
        var executable = OperatingSystem.IsWindows()
            ? Path.Combine(Path.GetDirectoryName(typeof(LocalService).Assembly.Location) ?? AppContext.BaseDirectory,
                "service", "transcript-service.exe")
            : Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../Resources/service/transcript-service"));
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, "desktop", "TubeTranscript.csproj")))
            dir = dir.Parent;
        var info = new ProcessStartInfo
        {
            FileName = executable, UseShellExecute = false, RedirectStandardInput = true,
            RedirectStandardOutput = true, CreateNoWindow = true
        };
        if (!File.Exists(executable))
        {
            // Source builds run the same entry point as the packaged service.
            if (dir == null) throw new IOException("找不到桌面字幕服務，請重新建置 App。");
            var venv = Path.Combine(dir.FullName, ".venv", OperatingSystem.IsWindows() ? @"Scripts\python.exe" : "bin/python");
            info.FileName = Environment.GetEnvironmentVariable("PYTHON") ?? (File.Exists(venv) ? venv : OperatingSystem.IsWindows() ? "python" : "python3");
            info.WorkingDirectory = dir.FullName;
            info.ArgumentList.Add(Path.Combine(dir.FullName, "desktop", "service.py"));
            info.Environment["PYTHONPATH"] = dir.FullName;
        }
        if (OperatingSystem.IsMacOS())
            info.Environment["PATH"] = $"{info.Environment["PATH"]}:/opt/homebrew/bin:/usr/local/bin";
        if (dir != null) info.Environment["TUBETRANSCRIPT_IMPORT_JOBS"] = Path.Combine(dir.FullName, "jobs");
        info.Environment.TryAdd("TUBETRANSCRIPT_DATA_DIR",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "TubeTranscript"));
        process = Process.Start(info) ?? throw new IOException("無法啟動本機字幕服務。");
        using var startup = CancellationTokenSource.CreateLinkedTokenSource(token);
        startup.CancelAfter(TimeSpan.FromSeconds(45));
        var line = await process.StandardOutput.ReadLineAsync(startup.Token);
        if (!int.TryParse(line, out var port) || port is < 1 or > 65535)
            throw new IOException("本機字幕服務啟動失敗，請檢查 Python 依賴或重新建置 App。");
        client.BaseAddress = new Uri($"http://127.0.0.1:{port}/");
        return await GetAsync("api/health", startup.Token);
    }

    public async Task<JsonElement> GetAsync(string path, CancellationToken token)
    {
        using var response = await client.GetAsync(path, token);
        return await ReadAsync(response, token);
    }

    public async Task<JsonElement> PostAsync(string path, object body, CancellationToken token)
    {
        using var response = await client.PostAsJsonAsync(path, body, token);
        return await ReadAsync(response, token);
    }

    public async Task<JsonElement> ChatGPTAsync(bool login, CancellationToken token)
    {
        // Signing in can take longer than the normal 35-second API timeout.
        using var auth = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false })
        {
            BaseAddress = client.BaseAddress, Timeout = TimeSpan.FromMinutes(4)
        };
        auth.DefaultRequestHeaders.Add("X-TubeTranscript", "review");
        using var response = login
            ? await auth.PostAsync("api/openai/login", null, token)
            : await auth.GetAsync("api/openai/status", token);
        return await ReadAsync(response, token);
    }

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response, CancellationToken token)
    {
        if (!response.IsSuccessStatusCode)
        {
            var text = await response.Content.ReadAsStringAsync(token);
            try
            {
                using var doc = JsonDocument.Parse(text);
                if (doc.RootElement.TryGetProperty("detail", out var detail))
                    throw new HttpRequestException(detail.ToString());
            }
            catch (JsonException) { }
            throw new HttpRequestException($"本機服務回應錯誤（{(int)response.StatusCode}）");
        }
        return await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: token);
    }

    public Task<byte[]> ExportAsync(string id, string format, string mode, CancellationToken token) =>
        client.GetByteArrayAsync($"api/jobs/{Uri.EscapeDataString(id)}/export?fmt={format}&mode={mode}", token);

    public Task<HttpResponseMessage> OpenVideoAsync(Guid exportId, CancellationToken token) =>
        client.GetAsync($"api/video-exports/{exportId:N}", HttpCompletionOption.ResponseHeadersRead, token);

    public void Dispose()
    {
        client.Dispose();
        if (process != null)
        {
            if (!process.HasExited)
            {
                process.StandardInput.Close();
                if (!process.WaitForExit(2000) && !process.HasExited)
                    process.Kill(entireProcessTree: true);
            }
            process.Dispose();
        }
    }
}
