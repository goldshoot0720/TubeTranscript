using System.Runtime.InteropServices;
using Avalonia.Controls;
using Avalonia.Platform;
using Avalonia.Platform.Storage;
using Avalonia.Threading;

namespace TubeTranscript;

public partial class ResultWindow : Window
{
    private readonly CancellationTokenSource lifetime = new();
    private bool savingVideo;

    public ResultWindow() => InitializeComponent();

    internal ResultWindow(LocalService service, string id, string title) : this()
    {
        Save.Click += async (_, _) => await ExportAsync(service, id, title);
        Title = $"{title} — TubeTranscript";
        void SaveVideo(string token)
        {
            if (Guid.TryParseExact(token, "N", out var exportId))
                Dispatcher.UIThread.Post(async () => await SaveVideoAsync(service, exportId));
        }
#if WINDOWS_DESKTOP
        var playerUri = service.PlayerUrl(id);
        var player = new NativeWebView();
        player.NavigationStarted += (_, e) =>
        {
            if (e.Request is not { IsAbsoluteUri: true } request || request.Scheme != playerUri.Scheme
                || request.Host != playerUri.Host || request.Port != playerUri.Port)
                e.Cancel = true;
            else if (request.AbsolutePath.StartsWith("/save-video/", StringComparison.Ordinal))
            {
                e.Cancel = true;
                SaveVideo(request.AbsolutePath["/save-video/".Length..]);
            }
        };
        player.Source = playerUri;
        PlayerArea.Content = player;
#else
        PlayerArea.Content = new MacPlayer(service.PlayerUrl(id), SaveVideo);
#endif
        Closed += (_, _) => lifetime.Cancel();
    }

    private async Task SaveVideoAsync(LocalService service, Guid exportId)
    {
        if (savingVideo || lifetime.IsCancellationRequested) return;
        savingVideo = true;
        string? temporary = null;
        try
        {
            using var response = await service.OpenVideoAsync(exportId, lifetime.Token);
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound)
                throw new IOException("下載連結已失效，請重新匯出影片。");
            response.EnsureSuccessStatusCode();
            var name = response.Content.Headers.ContentDisposition?.FileNameStar ?? "含字幕影片.mp4";
            using var file = await StorageProvider.SaveFilePickerAsync(new FilePickerSaveOptions
            {
                Title = "選擇匯出資料夾並儲存 MP4", SuggestedFileName = Path.GetFileName(name),
                DefaultExtension = "mp4", ShowOverwritePrompt = true,
                FileTypeChoices = [new FilePickerFileType("MP4 影片") { Patterns = ["*.mp4"] }]
            });
            if (file == null) return;
            var destination = file.TryGetLocalPath() ?? throw new IOException("請選擇本機或掛載磁碟的資料夾。");
            temporary = Path.Combine(Path.GetDirectoryName(destination)!, $".TubeTranscript-{Guid.NewGuid():N}.tmp");
            await using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write,
                FileShare.None, 81920, useAsync: true))
                await response.Content.CopyToAsync(stream, lifetime.Token);
            File.Move(temporary, destination, overwrite: true);
            temporary = null;
            ExportStatus.Text = $"已儲存至 {destination}";
            ExportStatus.IsVisible = true;
        }
        catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { }
        catch (Exception ex) { ExportStatus.Text = ex.Message; ExportStatus.IsVisible = true; }
        finally
        {
            savingVideo = false;
            if (temporary != null)
                try { File.Delete(temporary); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    private async Task ExportAsync(LocalService service, string id, string title)
    {
        var ext = MainWindow.SelectedTag(Format);
        var mode = MainWindow.SelectedTag(Mode);
        var safe = string.Join("_", title.Split(Path.GetInvalidFileNameChars().Concat([':', '\\']).ToArray()));
        if (safe.Length > 60) safe = safe[..60];
        var suffix = ((ComboBoxItem)Mode.SelectedItem!).Content;
        Save.IsEnabled = false;
        try
        {
            var bytes = await service.ExportAsync(id, ext, mode, lifetime.Token);
            var file = await StorageProvider.SaveFilePickerAsync(new FilePickerSaveOptions
            {
                Title = "匯出字幕", SuggestedFileName = $"{safe}_{suffix}.{ext}", DefaultExtension = ext,
                FileTypeChoices = [new FilePickerFileType(ext.ToUpperInvariant()) { Patterns = [$"*.{ext}"] }]
            });
            if (file == null) return;
            using (file)
            await using (var output = await file.OpenWriteAsync())
            {
                output.SetLength(0);
                await output.WriteAsync(bytes);
            }
            ExportStatus.Text = $"已儲存 {file.Name}";
            ExportStatus.IsVisible = true;
        }
        catch (Exception ex) { ExportStatus.Text = ex.Message; ExportStatus.IsVisible = true; }
        finally { Save.IsEnabled = true; }
    }

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void SaveVideoCallback([MarshalAs(UnmanagedType.LPUTF8Str)] string token);

    private sealed class MacPlayer(Uri uri, SaveVideoCallback saveVideo) : NativeControlHost
    {
        [DllImport("TranscriptPlayer")] private static extern IntPtr CreatePlayer([MarshalAs(UnmanagedType.LPUTF8Str)] string url, SaveVideoCallback saveVideo);
        [DllImport("TranscriptPlayer")] private static extern void DestroyPlayer(IntPtr view);

        protected override IPlatformHandle CreateNativeControlCore(IPlatformHandle parent) =>
            new PlatformHandle(CreatePlayer(uri.AbsoluteUri, saveVideo), "NSView");

        protected override void DestroyNativeControlCore(IPlatformHandle control) => DestroyPlayer(control.Handle);
    }
}
