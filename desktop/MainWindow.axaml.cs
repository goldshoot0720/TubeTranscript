using Avalonia;
using Avalonia.Controls;
using Avalonia.Automation;
using Avalonia.Media.Imaging;
using Avalonia.Interactivity;
using Avalonia.Input.Platform;
using Avalonia.Layout;
using Avalonia.Media;

namespace TubeTranscript;

public partial class MainWindow : Window
{
    private readonly LocalService service = new();
    private readonly CancellationTokenSource lifetime = new();
    private bool connected;
    private bool toolsReady;
    private bool running;
    private string? currentJob;
    private string resultTitle = "";
    private string? featuredId;
    private static readonly HttpClient Images = new() { Timeout = TimeSpan.FromSeconds(8) };

    public MainWindow()
    {
        InitializeComponent();
        InitializePreview();
        HistorySearch.TextChanged += (_, _) => FilterHistory();
        Verify.IsEnabled = false;
        Opened += async (_, _) => await Task.WhenAll(ConnectAsync(), RestoreCachedKeyAsync());
        Closed += (_, _) => { sampleTimer.Stop(); lifetime.Cancel(); service.Dispose(); };
        KeyInput.TextChanged += (_, _) => KeyHint.IsVisible = false;
    }

    private async Task ConnectAsync()
    {
        try
        {
            var health = await service.StartAsync(lifetime.Token);
            connected = true;
            Verify.IsEnabled = true;
            var missing = new List<string>();
            if (!health.GetProperty("ytdlp").GetBoolean()) missing.Add("yt-dlp");
            if (!health.GetProperty("ffmpeg").GetBoolean()) missing.Add("ffmpeg");
            toolsReady = missing.Count == 0;
            Whisper.IsEnabled = health.TryGetProperty("whisper", out var available) && available.GetBoolean();
            Whisper.IsChecked = Whisper.IsEnabled;
            WhisperHint.Text = Whisper.IsEnabled
                ? "依音訊複核辨識信心較低的詞，保留逐字時間。"
                : "安裝 whisper-cli 與多語模型後即可使用。";
            Generate.IsEnabled = toolsReady;
            HealthText.Text = toolsReady ? "本機服務已就緒" : "缺少影音處理工具";
            if (toolsReady) HealthDot.Fill = Brush.Parse("#17B885");
            else SetNotice($"請安裝 {string.Join("、", missing)} 後重新開啟 App。");
            await Task.WhenAll(LoadHistoryAsync(), CheckOpenAIAsync(false));
        }
        catch (Exception ex) { HealthText.Text = "本機服務未連線"; SetNotice(ex.Message); }
    }

    private async void OpenAILoginClicked(object? sender, RoutedEventArgs e) => await CheckOpenAIAsync(true);

    private async Task CheckOpenAIAsync(bool login)
    {
        OpenAILogin.IsEnabled = false;
        if (login) OpenAIStatus.Text = "請在瀏覽器完成登入…";
        try
        {
            var status = await service.ChatGPTAsync(login, lifetime.Token);
            bool signedIn = status.GetProperty("signed_in").GetBoolean();
            OpenAILogin.IsVisible = !signedIn;
            OpenAIStatus.Text = signedIn ? "已登入 ChatGPT，可在校閱頁潤色中文譯文。"
                : status.GetProperty("installed").GetBoolean() ? "可在校閱頁潤色中文譯文" : "請先安裝 Codex CLI。";
        }
        catch (Exception ex) { OpenAIStatus.Text = ex.Message; }
        finally { OpenAILogin.IsEnabled = true; }
    }

    private void SetNotice(string message)
    {
        Notice.Text = message;
        Notice.IsVisible = message.Length > 0;
    }

    private void SetPage(bool history)
    {
        PageScroll.ScrollToHome();
        if (history) SetPlaying(false);
        HistorySearch.IsVisible = history;
        NewPage.IsVisible = !history;
        HistoryPage.IsVisible = history;
        HistoryNav.Classes.Set("active", history);
        NewNav.Classes.Set("active", !history);
        Heading.Text = history ? "最近紀錄" : "雙語字幕工作室";
        Subheading.Text = history ? "選擇已完成的影片，播放或匯出雙語字幕。" : "將 YouTube 影片轉成雙語字幕，逐句校閱並匯出字幕檔。";
        if (toolsReady) SetNotice("");
    }

    private void NewClicked(object? sender, RoutedEventArgs e) => SetPage(false);

    private async void HistoryClicked(object? sender, RoutedEventArgs e)
    {
        SetPage(true);
        if (connected) await LoadHistoryAsync();
        else FilterHistory();
    }

    private void AdvancedClicked(object? sender, RoutedEventArgs e)
    {
        AdvancedOptions.IsVisible = !AdvancedOptions.IsVisible;
        Advanced.Content = AdvancedOptions.IsVisible ? "收合進階選項" : "進階選項";
    }

    private async void PasteClicked(object? sender, RoutedEventArgs e)
    {
        try
        {
            var text = Clipboard == null ? null : await Clipboard.TryGetTextAsync();
            if (!string.IsNullOrWhiteSpace(text))
            {
                UrlInput.Text = text.Trim();
                if (toolsReady) SetNotice("");
            }
            else SetNotice("剪貼簿沒有文字，請貼上影片網址。");
        }
        catch (Exception) { SetNotice("無法讀取剪貼簿，請直接在網址欄貼上。"); }
        UrlInput.Focus();
    }

    private async void GetKeyClicked(object? sender, RoutedEventArgs e)
    {
        try
        {
            if (await Launcher.LaunchUriAsync(new Uri("https://www.assemblyai.com/dashboard/signup"))) return;
        }
        catch (Exception ex) { SetNotice(ex.Message); return; }
        SetNotice("無法開啟瀏覽器，請前往 www.assemblyai.com 取得金鑰。");
    }

    private void FilterHistory()
    {
        var query = HistorySearch.Text?.Trim() ?? "";
        foreach (var item in HistoryItems.Children)
            item.IsVisible = item.Tag?.ToString()?.Contains(query, StringComparison.OrdinalIgnoreCase) == true;
        NoHistory.IsVisible = !HistoryItems.Children.Any(item => item.IsVisible);
        NoHistory.Text = query.Length > 0 ? "找不到符合的影片，請試試其他關鍵字。" : "尚無字幕紀錄";
    }

    private async Task LoadHistoryAsync()
    {
        try
        {
            var history = await service.GetAsync("api/jobs", lifetime.Token);
            HistoryItems.Children.Clear();
            foreach (var entry in history.EnumerateArray())
            {
                string id = entry.GetProperty("id").ToString();
                string title = entry.GetProperty("title").ToString();
                var row = new StackPanel { Spacing = 5 };
                row.Children.Add(new TextBlock { Text = title, FontWeight = FontWeight.SemiBold, TextWrapping = TextWrapping.Wrap });
                row.Children.Add(new TextBlock { Text = $"{entry.GetProperty("cues")} 句  ·  {entry.GetProperty("created")}",
                    FontSize = 12, Foreground = Brush.Parse("#63728A") });
                var button = new Button { Content = row, HorizontalAlignment = HorizontalAlignment.Stretch,
                    HorizontalContentAlignment = HorizontalAlignment.Stretch, Padding = new Thickness(13, 10) };
                button.Tag = title + " " + entry.GetProperty("title_trans").ToString();
                AutomationProperties.SetName(button, title);
                button.Click += (_, _) => OpenResult(id, title);
                HistoryItems.Children.Add(button);
            }
            FilterHistory();
            if (history.GetArrayLength() > 0)
            {
                var latest = history[0];
                var id = latest.GetProperty("id").ToString();
                if (featuredId == id) return;
                featuredId = id;
                FeaturedTitle.Text = latest.GetProperty("title").ToString();
                var duration = TimeSpan.FromSeconds(latest.GetProperty("duration").GetDouble());
                FeaturedMeta.Text = $"{(int)duration.TotalMinutes}:{duration.Seconds:00}  ·  {latest.GetProperty("cues")} 句字幕  ·  {latest.GetProperty("created")}";
                FeaturedOpen.IsVisible = true;
                (FeaturedImage.Source as IDisposable)?.Dispose();
                FeaturedImage.Source = null;
                var thumb = latest.GetProperty("thumb").ToString();
                if (Uri.TryCreate(thumb, UriKind.Absolute, out var uri) && uri.Scheme == "https" &&
                    (uri.Host == "i.ytimg.com" || uri.Host == "img.youtube.com"))
                {
                    try
                    {
                        var bytes = await Images.GetByteArrayAsync(uri, lifetime.Token);
                        using var stream = new MemoryStream(bytes, writable: false);
                        if (featuredId == id) FeaturedImage.Source = Bitmap.DecodeToWidth(stream, 240);
                    }
                    catch (Exception ex) when (ex is HttpRequestException or IOException or OperationCanceledException or ArgumentException) { }
                }
            }
        }
        catch (Exception ex) { SetNotice(ex.Message); }
    }

    private void FeaturedClicked(object? sender, RoutedEventArgs e)
    {
        if (featuredId != null) OpenResult(featuredId, FeaturedTitle.Text ?? "");
    }

    private async void VerifyClicked(object? sender, RoutedEventArgs e)
    {
        var key = KeyInput.Text?.Trim() ?? "";
        Verify.IsEnabled = false;
        KeyHint.IsVisible = true;
        KeyHint.Text = "正在驗證…";
        try
        {
            var reply = await service.PostAsync("api/validate-key", new { api_key = key }, lifetime.Token);
            if (key == KeyInput.Text?.Trim()) KeyHint.Text = reply.GetProperty("message").ToString();
        }
        catch (Exception ex) { KeyHint.Text = ex.Message; }
        finally { Verify.IsEnabled = true; }
    }

    internal static string SelectedTag(ComboBox box) => ((ComboBoxItem)box.SelectedItem!).Tag!.ToString()!;

    private async void GenerateClicked(object? sender, RoutedEventArgs e)
    {
        if (running || !toolsReady) return;
        var url = UrlInput.Text?.Trim();
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
            || !(uri.Host == "youtu.be" || uri.Host == "youtube.com" || uri.Host.EndsWith(".youtube.com", StringComparison.OrdinalIgnoreCase)))
        {
            SetNotice("請輸入完整的 YouTube 影片網址。"); UrlInput.Focus(); return;
        }
        var key = KeyInput.Text?.Trim() ?? "";
        if (key.Length < 20) { SetNotice("請輸入 AssemblyAI API Key。"); KeyInput.Focus(); return; }

        running = true;
        SetNotice("");
        ShowResult.IsVisible = false;
        Form.IsEnabled = false;
        SetPlaying(false);
        ProgressCard.IsVisible = true;
        Avalonia.Threading.Dispatcher.UIThread.Post(() => ProgressCard.BringIntoView(), Avalonia.Threading.DispatcherPriority.Loaded);
        Progress.Value = 0;
        ProgressText.Text = "正在建立任務…";
        ProgressDetail.Text = "";
        try
        {
            var reply = await service.PostAsync("api/jobs", new { url, api_key = key, whisper = Whisper.IsChecked == true,
                src_lang = SelectedTag(SourceLang), target_lang = SelectedTag(TargetLang), cookies = SelectedTag(Cookies) }, lifetime.Token);
            currentJob = reply.GetProperty("job_id").GetString()!;
            while (true)
            {
                var status = await service.GetAsync($"api/jobs/{currentJob}", lifetime.Token);
                var phase = status.GetProperty("status").GetString();
                Progress.Value = status.GetProperty("progress").GetDouble();
                ProgressDetail.Text = status.GetProperty("message").ToString();
                if (phase == "error") throw new InvalidOperationException(status.GetProperty("error").ToString());
                if (phase == "done")
                {
                    resultTitle = status.GetProperty("title").ToString();
                    ProgressText.Text = "字幕可供校閱";
                    ShowResult.IsVisible = true;
                    OpenResult(currentJob, resultTitle);
                    await LoadHistoryAsync();
                    break;
                }
                var step = status.GetProperty("step").GetInt32();
                ProgressText.Text = $"{status.GetProperty("steps")[step]}  ·  {Progress.Value:0}%";
                await Task.Delay(1000, lifetime.Token);
            }
        }
        catch (Exception ex) { ProgressText.Text = "任務中斷"; ProgressDetail.Text = ex.Message; }
        finally { running = false; Form.IsEnabled = true; }
    }

    private void ShowResultClicked(object? sender, RoutedEventArgs e)
    {
        if (currentJob != null) OpenResult(currentJob, resultTitle);
    }

    private void OpenResult(string id, string title)
    {
        var window = new ResultWindow(service, id, title);
        window.Show(this);
    }
}
