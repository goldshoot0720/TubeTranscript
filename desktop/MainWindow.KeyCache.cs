using System.Runtime.InteropServices;
using Avalonia.Interactivity;

namespace TubeTranscript;

public partial class MainWindow
{
    private string? cachedKey;
    private static readonly WindowsCredential Credential = new("TubeTranscript/AssemblyAI");

    [DllImport("TranscriptPlayer")] private static extern int ReadCachedKey(out IntPtr key);
    [DllImport("TranscriptPlayer")] private static extern int SaveCachedKey([MarshalAs(UnmanagedType.LPUTF8Str)] string key);
    [DllImport("TranscriptPlayer")] private static extern int ClearCachedKey();

    private static void CheckKeychain(int status)
    {
        if (status != 0) throw new InvalidOperationException($"無法存取 macOS 鑰匙圈（{status}）。");
    }

    private async Task RestoreCachedKeyAsync()
    {
        if (!OperatingSystem.IsMacOS() && !OperatingSystem.IsWindows())
        {
            CacheActions.IsVisible = false;
            CacheHint.Text = "金鑰只保留在本次開啟的 App 中。";
            return;
        }
        CacheActions.IsEnabled = false;
        try
        {
            var saved = await Task.Run(() =>
            {
                if (OperatingSystem.IsWindows()) return Credential.Read();
                CheckKeychain(ReadCachedKey(out var data));
                try { return Marshal.PtrToStringUTF8(data); }
                finally { Marshal.FreeCoTaskMem(data); }
            });
            if (lifetime.IsCancellationRequested) return;
            if (string.IsNullOrEmpty(KeyInput.Text)) KeyInput.Text = saved;
            DisplayCache(saved);
        }
        catch (InvalidOperationException ex)
        {
            CacheHint.Text = ex.Message;
            ForgetKey.IsVisible = true;
        }
        finally { CacheActions.IsEnabled = true; }
    }

    private void DisplayCache(string? key)
    {
        cachedKey = key;
        ForgetKey.IsVisible = key != null;
        var store = OperatingSystem.IsWindows() ? "Windows 認證管理員" : "這台 Mac 的鑰匙圈";
        CacheHint.Text = key == null ? $"可將金鑰儲存在{store}。" : "已永久記住，下次開啟會自動帶入。";
    }

    private async void RememberKeyClicked(object? sender, RoutedEventArgs e)
    {
        var key = KeyInput.Text?.Trim() ?? "";
        if (key.Length < 20) { CacheHint.Text = "請先輸入完整的 AssemblyAI API Key。"; KeyInput.Focus(); return; }
        CacheActions.IsEnabled = false;
        try
        {
            await Task.Run(() =>
            {
                if (OperatingSystem.IsWindows()) Credential.Save(key);
                else CheckKeychain(SaveCachedKey(key));
            });
            if (!lifetime.IsCancellationRequested) DisplayCache(key);
        }
        catch (InvalidOperationException ex) { CacheHint.Text = ex.Message; }
        finally { CacheActions.IsEnabled = true; }
    }

    private async void ForgetKeyClicked(object? sender, RoutedEventArgs e)
    {
        CacheActions.IsEnabled = false;
        try
        {
            await Task.Run(() =>
            {
                if (OperatingSystem.IsWindows()) Credential.Clear();
                else CheckKeychain(ClearCachedKey());
            });
            if (KeyInput.Text?.Trim() == cachedKey) KeyInput.Clear();
            DisplayCache(null);
            CacheHint.Text = "已清除儲存的金鑰。";
        }
        catch (InvalidOperationException ex) { CacheHint.Text = ex.Message; }
        finally { CacheActions.IsEnabled = true; }
    }
}
