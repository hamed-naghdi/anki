using System.Net.Http.Headers;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;

namespace Dictionary.Api.Speech;

/// <summary>Why speech couldn't be produced, worded for the user.</summary>
public sealed class TextToSpeechException(string message, int statusCode) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}

/// <summary>
/// Speaks text through Azure AI Speech's REST API as an MP3, caching every result on disk by
/// locale + voice + text - a card is previewed, saved and re-saved, but Azure is asked only once.
/// </summary>
public sealed class AzureTextToSpeech(
    HttpClient http,
    IOptions<AzureSpeechOptions> options,
    ILogger<AzureTextToSpeech> logger)
{
    private readonly AzureSpeechOptions _options = options.Value;

    public async Task<byte[]> SynthesizeAsync(string locale, string text, CancellationToken cancellationToken)
    {
        text = text.Trim();
        if (text.Length == 0)
        {
            throw new TextToSpeechException("There's no text to speak.", StatusCodes.Status400BadRequest);
        }
        if (text.Length > _options.MaxTextLength)
        {
            throw new TextToSpeechException(
                $"The text is too long to speak ({text.Length} characters, at most {_options.MaxTextLength}).",
                StatusCodes.Status400BadRequest);
        }
        if (!_options.Voices.TryGetValue(locale, out var voice))
        {
            throw new TextToSpeechException(
                $"No voice is configured for \"{locale}\".", StatusCodes.Status400BadRequest);
        }

        var cacheFile = CacheFile(locale, voice, text);
        if (cacheFile is not null && File.Exists(cacheFile))
        {
            return await File.ReadAllBytesAsync(cacheFile, cancellationToken);
        }

        if (string.IsNullOrWhiteSpace(_options.Key) || string.IsNullOrWhiteSpace(_options.Region))
        {
            throw new TextToSpeechException(
                "Text-to-speech isn't configured: set AzureSpeech:Key (dotnet user-secrets) and AzureSpeech:Region.",
                StatusCodes.Status503ServiceUnavailable);
        }

        var audio = await RequestAsync(locale, voice, text, cancellationToken);

        if (cacheFile is not null)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(cacheFile)!);
                await File.WriteAllBytesAsync(cacheFile, audio, cancellationToken);
            }
            catch (IOException ex)
            {
                logger.LogWarning(ex, "Couldn't cache speech audio at {Path}", cacheFile);
            }
        }
        return audio;
    }

    private async Task<byte[]> RequestAsync(string locale, string voice, string text, CancellationToken cancellationToken)
    {
        var ssml =
            $"<speak version='1.0' xml:lang='{locale}'><voice name='{voice}'>{SecurityElement.Escape(text)}</voice></speak>";
        using var request = new HttpRequestMessage(
            HttpMethod.Post, $"https://{_options.Region}.tts.speech.microsoft.com/cognitiveservices/v1")
        {
            Content = new StringContent(ssml, Encoding.UTF8, "application/ssml+xml"),
        };
        request.Headers.Add("Ocp-Apim-Subscription-Key", _options.Key);
        request.Headers.Add("X-Microsoft-OutputFormat", "audio-24khz-48kbitrate-mono-mp3");
        request.Headers.UserAgent.Add(new ProductInfoHeaderValue("anki-dictionary", "1.0"));

        using var response = await http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            logger.LogWarning("Azure Speech answered {Status}: {Body}", (int)response.StatusCode, body);
            var reason = (int)response.StatusCode switch
            {
                401 or 403 => "Azure rejected the key - check AzureSpeech:Key and AzureSpeech:Region.",
                429 => "Azure's rate limit or free quota was hit - try again later.",
                _ => $"Azure Speech failed ({(int)response.StatusCode} {response.ReasonPhrase}).",
            };
            throw new TextToSpeechException(reason, StatusCodes.Status502BadGateway);
        }
        return await response.Content.ReadAsByteArrayAsync(cancellationToken);
    }

    private string? CacheFile(string locale, string voice, string text)
    {
        if (string.IsNullOrWhiteSpace(_options.CachePath))
        {
            return null;
        }
        var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"{voice}\n{text}")));
        return Path.Combine(_options.CachePath, $"{locale}-{hash}.mp3");
    }
}
