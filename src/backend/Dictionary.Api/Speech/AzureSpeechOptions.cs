namespace Dictionary.Api.Speech;

/// <summary>
/// Azure AI Speech, used to turn a card's custom text into audio. The key is a secret: it's never
/// in appsettings - set it with <c>dotnet user-secrets set "AzureSpeech:Key" "..."</c> (or the
/// <c>AzureSpeech__Key</c> environment variable).
/// </summary>
public sealed class AzureSpeechOptions
{
    public const string SectionName = "AzureSpeech";

    /// <summary>The Speech resource's region, e.g. "germanywestcentral".</summary>
    public string Region { get; set; } = "";

    public string Key { get; set; } = "";

    /// <summary>Which neural voice speaks each supported locale - the frontend offers exactly these.</summary>
    public Dictionary<string, string> Voices { get; set; } = new(StringComparer.OrdinalIgnoreCase)
    {
        ["en-US"] = "en-US-AvaNeural",
        ["en-GB"] = "en-GB-SoniaNeural",
        ["de-DE"] = "de-DE-KatjaNeural",
    };

    /// <summary>
    /// Where generated audio is kept, so the same text is only ever paid for once; empty disables it.
    /// </summary>
    public string? CachePath { get; set; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "anki-dictionary", "tts");

    /// <summary>Longest text accepted in one request - a card's custom text, not a chapter.</summary>
    public int MaxTextLength { get; set; } = 1000;
}
