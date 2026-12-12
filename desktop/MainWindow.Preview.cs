using System.Diagnostics;
using System.Text.Json;
using Avalonia.Automation;
using Avalonia.Controls.Documents;
using Avalonia.Interactivity;
using Avalonia.Media;
using Avalonia.Platform;
using Avalonia.Threading;

namespace TubeTranscript;

public partial class MainWindow
{
    private const int LineSeconds = 4;
    private readonly DispatcherTimer sampleTimer = new() { Interval = TimeSpan.FromMilliseconds(60) };
    private readonly Stopwatch sampleClock = new();
    private Dictionary<string, string>[] lines = [];
    private (int index, string lang, int spoken) painted = (-1, "", 0);

    private void InitializePreview()
    {
        using var stream = AssetLoader.Open(new Uri("avares://TubeTranscript/Assets/sample.json"));
        lines = JsonSerializer.Deserialize<Dictionary<string, string>[]>(stream)!;
        Playhead.Maximum = lines.Length * LineSeconds;
        Playhead.Value = 10.5;
        SourceLang.SelectionChanged += (_, _) => UpdateSample();
        TargetLang.SelectionChanged += (_, _) => UpdateSample();
        Playhead.ValueChanged += (_, _) => UpdateSample();
        sampleTimer.Tick += (_, _) =>
        {
            var elapsed = sampleClock.Elapsed.TotalSeconds;
            sampleClock.Restart();
            Playhead.Value = Math.Min(Playhead.Maximum, Playhead.Value + elapsed);
            if (Playhead.Value >= Playhead.Maximum) SetPlaying(false);
        };
        UpdateSample();
    }

    private void UpdateSample()
    {
        var time = Playhead.Value;
        var index = Math.Min((int)time / LineSeconds, lines.Length - 1);
        var lang = SelectedTag(SourceLang);
        if (lang == "auto") lang = "en";
        var line = lines[index];
        SampleTime.Text = $"0:{(int)time:00} / 0:{Playhead.Maximum:00}";
        TranslatedLine.Text = line[SelectedTag(TargetLang)];

        // Spaces in the shared sample mark the words to highlight, including for Japanese.
        var groups = line[lang].Split(' ');
        var spoken = Math.Min(groups.Length, (int)((time / LineSeconds - index) * groups.Length) + 1);
        if (painted == (index, lang, spoken)) return;
        painted = (index, lang, spoken);
        var separator = lang == "ja" ? "" : " ";
        var runs = OriginalLine.Inlines!;
        runs.Clear();
        runs.Add(new Run(string.Join(separator, groups.Take(spoken))));
        if (spoken < groups.Length)
            runs.Add(new Run(separator + string.Join(separator, groups.Skip(spoken))) { Foreground = Brush.Parse("#BAFFFFFF") });
    }

    private void ModeClicked(object? sender, RoutedEventArgs e)
    {
        foreach (var button in new[] { Both, Original, Translation })
            button.Classes.Set("active", sender == button);
        OriginalLine.IsVisible = sender != Translation;
        TranslatedLine.IsVisible = sender != Original;
    }

    private void PlayClicked(object? sender, RoutedEventArgs e)
    {
        if (Playhead.Value >= Playhead.Maximum) Playhead.Value = 0;
        SetPlaying(!sampleTimer.IsEnabled);
    }

    private void SetPlaying(bool play)
    {
        if (play) sampleClock.Restart();
        else sampleClock.Reset();
        sampleTimer.IsEnabled = play;
        PlayIcon.Data = StreamGeometry.Parse(play ? "M0 0H5V16H0Z M9 0H14V16H9Z" : "M0 0L14 8L0 16Z");
        AutomationProperties.SetName(PreviewToggle, play ? "暫停範例" : "播放字幕範例");
    }
}
