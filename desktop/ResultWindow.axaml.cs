using System.Runtime.InteropServices;
using System.Diagnostics;
using Avalonia.Controls;
using Avalonia.Platform;
using Avalonia.Platform.Storage;

namespace TubeTranscript;

public partial class ResultWindow : Window
{
    private readonly CancellationTokenSource lifetime = new();

    public ResultWindow() => InitializeComponent();

    internal ResultWindow(LocalService service, string id, string title) : this()
    {
        Save.Click += async (_, _) => await ExportAsync(service, id, title);
        Title = $"{title} — TubeTranscript";
#if WINDOWS_DESKTOP
        var playerUri = service.PlayerUrl(id);
        var player = new NativeWebView();
        player.NavigationStarted += (_, e) =>
        {
            if (e.Request is not { IsAbsoluteUri: true } request || request.Scheme != playerUri.Scheme
                || request.Host != playerUri.Host || request.Port != playerUri.Port)
                e.Cancel = true;
            else if (request.AbsolutePath.StartsWith("/api/video-exports/", StringComparison.Ordinal))
            {
                e.Cancel = true;
                try { Process.Start(new ProcessStartInfo(request.AbsoluteUri) { UseShellExecute = true }); }
                catch (Exception ex) { ExportStatus.Text = ex.Message; ExportStatus.IsVisible = true; }
            }
        };
        player.Source = playerUri;
        PlayerArea.Content = player;
#else
        PlayerArea.Content = new MacPlayer(service.PlayerUrl(id));
#endif
        Closed += (_, _) => lifetime.Cancel();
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

    private sealed class MacPlayer(Uri uri) : NativeControlHost
    {
        [DllImport("TranscriptPlayer")] private static extern IntPtr CreatePlayer([MarshalAs(UnmanagedType.LPUTF8Str)] string url);
        [DllImport("TranscriptPlayer")] private static extern void DestroyPlayer(IntPtr view);

        protected override IPlatformHandle CreateNativeControlCore(IPlatformHandle parent) =>
            new PlatformHandle(CreatePlayer(uri.AbsoluteUri), "NSView");

        protected override void DestroyNativeControlCore(IPlatformHandle control) => DestroyPlayer(control.Handle);
    }
}
