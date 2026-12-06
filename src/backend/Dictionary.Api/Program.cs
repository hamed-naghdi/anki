using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using Dictionary.Api.Http;
using Dictionary.Api.Http.Cloudflare;
using Dictionary.Api.Models;
using Dictionary.Api.Providers;
using Dictionary.Api.Providers.Longman;
using Dictionary.Api.Providers.Longman.Models;
using Dictionary.Api.Providers.Oxford;
using Dictionary.Api.Providers.Oxford.Models;
using Dictionary.Api.Speech;
using Scalar.AspNetCore;

const string FrontendCorsPolicy = "FrontendDev";

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();

builder.Services.AddCors(options =>
{
    options.AddPolicy(FrontendCorsPolicy, policy =>
    {
        var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod();
    });
});

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingDefault;
    options.SerializerOptions.TypeInfoResolver = new DefaultJsonTypeInfoResolver
    {
        Modifiers = { DictionaryJsonPolymorphism.Apply },
    };
});

builder.Services.AddTransient<PoliteHttpMessageHandler>();
builder.Services
    .AddHttpClient<LongmanDictionaryProvider>(client =>
    {
        client.BaseAddress = new Uri("https://www.ldoceonline.com/");
        client.Timeout = TimeSpan.FromSeconds(15);
    })
    .AddHttpMessageHandler<PoliteHttpMessageHandler>();

// Oxford sits behind Cloudflare's JavaScript bot challenge, which plain HttpClient can't pass. A real
// browser clears it once; the cookie it earns then lets plain HTTP through until it expires (see
// CloudflareClearanceHandler). Oxford is the only Cloudflare site so far, hence unkeyed singletons.
var oxfordAddress = new Uri("https://www.oxfordlearnersdictionaries.com/");
var oxfordCloudflare = builder.Configuration.GetSection("Oxford:Cloudflare").Get<CloudflareOptions>() ?? new CloudflareOptions();
builder.Services.AddSingleton<ICloudflareBrowser>(sp => new CloudflareBrowser(
    oxfordAddress, oxfordCloudflare, sp.GetRequiredService<ILogger<CloudflareBrowser>>()));
builder.Services.AddSingleton(sp => new CloudflareClearanceStore(
    oxfordAddress,
    sp.GetRequiredService<ICloudflareBrowser>(),
    oxfordCloudflare.CachePath,
    sp.GetRequiredService<ILogger<CloudflareClearanceStore>>()));
builder.Services.AddTransient<CloudflareClearanceHandler>();
builder.Services
    .AddHttpClient<OxfordDictionaryProvider>(client =>
    {
        client.BaseAddress = oxfordAddress;
        // Room for a challenge solve (browser launch + challenge) on top of the polite delay.
        client.Timeout = TimeSpan.FromSeconds(60);
    })
    // Cookies come from CloudflareClearanceStore, which outlives the handlers the factory recycles.
    .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { UseCookies = false })
    .AddHttpMessageHandler<PoliteHttpMessageHandler>()
    // Innermost, so its User-Agent (the one the clearance was earned with) wins over the rotating one.
    .AddHttpMessageHandler<CloudflareClearanceHandler>();

builder.Services.AddScoped<IDictionaryProvider<LongmanDictionaryEntry>>(sp => sp.GetRequiredService<LongmanDictionaryProvider>());
builder.Services.AddScoped<IDictionaryProvider<OxfordDictionaryEntry>>(sp => sp.GetRequiredService<OxfordDictionaryProvider>());

// Every dictionary source needs exactly one line here to take part in the multi-dictionary
// lookup endpoint below - IEnumerable<IDictionarySource> picks up every registration.
builder.Services.AddScoped<IDictionarySource, LongmanDictionarySource>();
builder.Services.AddScoped<IDictionarySource, OxfordDictionarySource>();

// Text-to-speech for custom text on cards. The key comes from user-secrets, never appsettings.
builder.Services.Configure<AzureSpeechOptions>(builder.Configuration.GetSection(AzureSpeechOptions.SectionName));
builder.Services.AddHttpClient<AzureTextToSpeech>(client => client.Timeout = TimeSpan.FromSeconds(30));

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference();
}

app.UseHttpsRedirection();

app.UseCors(FrontendCorsPolicy);

app.MapGet("/api/dictionaries/longman/{word}", async (string word, IDictionaryProvider<LongmanDictionaryEntry> provider, CancellationToken cancellationToken) =>
    {
        var result = await provider.LookupAsync(word, cancellationToken);
        return Results.Ok(result);
    })
    .WithName("LookupLongmanWord");

app.MapGet("/api/dictionaries/oxford/{word}", async (string word, IDictionaryProvider<OxfordDictionaryEntry> provider, CancellationToken cancellationToken) =>
    {
        var result = await provider.LookupAsync(word, cancellationToken);
        return Results.Ok(result);
    })
    .WithName("LookupOxfordWord");

app.MapGet("/api/dictionaries/lookup/{word}", async (
        string word,
        string[]? sources,
        IEnumerable<IDictionarySource> allSources,
        CancellationToken cancellationToken) =>
    {
        var requestedKeys = ParseRequestedSourceKeys(sources);
        var selectedSources = requestedKeys is null
            ? allSources
            : allSources.Where(source => requestedKeys.Contains(source.Key));

        var results = await Task.WhenAll(selectedSources.Select(source => source.LookupAsync(word, cancellationToken)));

        return Results.Ok(new DictionarySearchResult { Word = word, Results = results.ToList() });
    })
    .WithName("LookupWordAcrossDictionaries");

// A GET (not a POST) so the card preview can point an <audio src> straight at it.
app.MapGet("/api/tts", async (string locale, string text, AzureTextToSpeech tts, CancellationToken cancellationToken) =>
    {
        try
        {
            var audio = await tts.SynthesizeAsync(locale, text, cancellationToken);
            return Results.File(audio, "audio/mpeg");
        }
        catch (TextToSpeechException ex)
        {
            return Results.Problem(ex.Message, statusCode: ex.StatusCode);
        }
    })
    .WithName("SpeakText");

app.Run();

// null (no ?sources= at all) = no filter, query every registered source. "all" is accepted as an
// explicit alias for the same thing. Repeat the query param per source, e.g.
// ?sources=oxford&sources=longman.
static HashSet<string>? ParseRequestedSourceKeys(string[]? sources)
{
    if (sources is null || sources.Length == 0)
    {
        return null;
    }

    var keys = sources
        .Where(s => !string.IsNullOrWhiteSpace(s))
        .Select(s => s.Trim())
        .ToHashSet(StringComparer.OrdinalIgnoreCase);

    return keys.Contains("all") ? null : keys;
}
