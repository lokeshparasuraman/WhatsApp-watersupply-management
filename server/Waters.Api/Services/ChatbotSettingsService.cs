using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;

namespace Waters.Api.Services;

public sealed class ChatbotMenuOption
{
    [JsonPropertyName("key")] public string Key { get; set; } = string.Empty;
    [JsonPropertyName("icon")] public string Icon { get; set; } = "•";
    [JsonPropertyName("label")] public string Label { get; set; } = string.Empty;
    [JsonPropertyName("sublabel")] public string Sublabel { get; set; } = string.Empty;
    [JsonPropertyName("section")] public string Section { get; set; } = "order";
    [JsonPropertyName("action")] public string Action { get; set; } = "home";
    [JsonPropertyName("enabled")] public bool Enabled { get; set; } = true;
}

public sealed class ChatbotCanSizeOption
{
    [JsonPropertyName("key")] public string Key { get; set; } = string.Empty;
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("price")] public double Price { get; set; }
    [JsonPropertyName("enabled")] public bool Enabled { get; set; } = true;
}

public sealed class ChatbotTimeSlotOption
{
    [JsonPropertyName("key")] public string Key { get; set; } = string.Empty;
    [JsonPropertyName("icon")] public string Icon { get; set; } = "⏰";
    [JsonPropertyName("label")] public string Label { get; set; } = string.Empty;
    [JsonPropertyName("enabled")] public bool Enabled { get; set; } = true;
}

public sealed class ChatbotPaymentOption
{
    [JsonPropertyName("key")] public string Key { get; set; } = string.Empty;
    [JsonPropertyName("value")] public string Value { get; set; } = "cod";
    [JsonPropertyName("label")] public string Label { get; set; } = string.Empty;
    [JsonPropertyName("enabled")] public bool Enabled { get; set; } = true;
}

public sealed class ChatbotPromptsConfig
{
    [JsonPropertyName("askNameHome")] public string AskNameHome { get; set; } = string.Empty;
    [JsonPropertyName("askNameCommercial")] public string AskNameCommercial { get; set; } = string.Empty;
    [JsonPropertyName("askPhone")] public string AskPhone { get; set; } = string.Empty;
    [JsonPropertyName("askAddressHome")] public string AskAddressHome { get; set; } = string.Empty;
    [JsonPropertyName("askAddressCommercial")] public string AskAddressCommercial { get; set; } = string.Empty;
    [JsonPropertyName("askArea")] public string AskArea { get; set; } = string.Empty;
    [JsonPropertyName("askPincode")] public string AskPincode { get; set; } = string.Empty;
    [JsonPropertyName("askLandmark")] public string AskLandmark { get; set; } = string.Empty;
    [JsonPropertyName("askDate")] public string AskDate { get; set; } = string.Empty;
    [JsonPropertyName("askQuery")] public string AskQuery { get; set; } = string.Empty;
    [JsonPropertyName("askSubFreq")] public string AskSubFreq { get; set; } = string.Empty;
    [JsonPropertyName("queryReceived")] public string QueryReceived { get; set; } = string.Empty;
    [JsonPropertyName("orderConfirmedFooter")] public string OrderConfirmedFooter { get; set; } = string.Empty;
    [JsonPropertyName("deliveredFooter")] public string DeliveredFooter { get; set; } = string.Empty;
}

public sealed class ChatbotConfig
{
    [JsonPropertyName("brandName")] public string BrandName { get; set; } = "SREE SHAKTHI WATERS";
    [JsonPropertyName("brandTagline")] public string BrandTagline { get; set; } = "Fresh Packaged Drinking Water · Doorstep Delivery";
    [JsonPropertyName("trackUrl")] public string TrackUrl { get; set; } = string.Empty;
    [JsonPropertyName("mainMenuHeader")] public string MainMenuHeader { get; set; } = string.Empty;
    [JsonPropertyName("mainMenuFooter")] public string MainMenuFooter { get; set; } = "👉 *Reply with a number (1–7)*\n_Shortcuts: *REPEAT* · *TRACK* · *MENU*_";
    [JsonPropertyName("mainMenuOptions")] public List<ChatbotMenuOption> MainMenuOptions { get; set; } = new();
    [JsonPropertyName("canSizes")] public List<ChatbotCanSizeOption> CanSizes { get; set; } = new();
    [JsonPropertyName("timeSlots")] public List<ChatbotTimeSlotOption> TimeSlots { get; set; } = new();
    [JsonPropertyName("paymentModes")] public List<ChatbotPaymentOption> PaymentModes { get; set; } = new();
    [JsonPropertyName("prompts")] public ChatbotPromptsConfig Prompts { get; set; } = new();
    [JsonPropertyName("updatedAt")] public string? UpdatedAt { get; set; }
}

public sealed class ChatbotSettingsService
{
    private const string CacheKey = "waters:chatbot_settings:v1";
    private readonly NpgsqlDataSource _dataSource;
    private readonly IMemoryCache _cache;

    public ChatbotSettingsService(NpgsqlDataSource dataSource, IMemoryCache cache)
    {
        _dataSource = dataSource;
        _cache = cache;
    }

    public static ChatbotConfig CreateDefaults() => new()
    {
        BrandName = "SREE SHAKTHI WATERS",
        BrandTagline = "Packaged Drinking Water",
        TrackUrl = string.Empty,
        MainMenuHeader = string.Empty,
        MainMenuFooter = "Reply 1-7 to choose. Type MENU anytime.",
        MainMenuOptions = new List<ChatbotMenuOption>
        {
            new() { Key = "1", Icon = "1.", Label = "Home Order", Sublabel = "", Section = "order", Action = "home", Enabled = true },
            new() { Key = "2", Icon = "2.", Label = "Commercial / Bulk Order", Sublabel = "", Section = "order", Action = "commercial", Enabled = true },
            new() { Key = "3", Icon = "3.", Label = "Repeat Last Order", Sublabel = "", Section = "order", Action = "repeat", Enabled = true },
            new() { Key = "4", Icon = "4.", Label = "Subscription", Sublabel = "", Section = "order", Action = "subscription", Enabled = true },
            new() { Key = "5", Icon = "5.", Label = "Track Order", Sublabel = "", Section = "support", Action = "track", Enabled = true },
            new() { Key = "6", Icon = "6.", Label = "Cancel Order", Sublabel = "", Section = "support", Action = "cancel", Enabled = true },
            new() { Key = "7", Icon = "7.", Label = "Support / Query", Sublabel = "", Section = "support", Action = "support", Enabled = true },
        },
        CanSizes = new List<ChatbotCanSizeOption>
        {
            new() { Key = "1", Name = "20L Can", Price = 45, Enabled = true },
            new() { Key = "2", Name = "10L Can", Price = 30, Enabled = true },
            new() { Key = "3", Name = "5L Jar", Price = 25, Enabled = true },
            new() { Key = "4", Name = "1L Case (12)", Price = 120, Enabled = true },
        },
        TimeSlots = new List<ChatbotTimeSlotOption>
        {
            new() { Key = "1", Icon = "", Label = "07:00 AM - 09:00 AM", Enabled = true },
            new() { Key = "2", Icon = "", Label = "09:00 AM - 11:00 AM", Enabled = true },
            new() { Key = "3", Icon = "", Label = "11:00 AM - 01:00 PM", Enabled = true },
            new() { Key = "4", Icon = "", Label = "02:00 PM - 04:00 PM", Enabled = true },
            new() { Key = "5", Icon = "", Label = "04:00 PM - 06:00 PM", Enabled = true },
        },
        PaymentModes = new List<ChatbotPaymentOption>
        {
            new() { Key = "1", Value = "upi", Label = "UPI", Enabled = true },
            new() { Key = "2", Value = "cod", Label = "Cash on Delivery (COD)", Enabled = true },
            new() { Key = "3", Value = "wallet", Label = "Prepaid Wallet", Enabled = true },
        },
        Prompts = new ChatbotPromptsConfig
        {
            AskNameHome = "Home Order\n\nEnter your name:",
            AskNameCommercial = "Commercial Order\n\nEnter contact name:",
            AskPhone = "Thanks, {name}.\n\nEnter 10-digit mobile number (or reply SAME to use {from}):",
            AskAddressHome = "Enter delivery address (or share your WhatsApp location pin):",
            AskAddressCommercial = "Enter business delivery address (or share your WhatsApp location pin):",
            AskArea = "Enter area / locality:",
            AskPincode = "Enter 6-digit pincode:",
            AskLandmark = "Enter nearby landmark:",
            AskDate = "Delivery date:\nReply today ({today}), tomorrow ({tomorrow}), or YYYY-MM-DD:",
            AskQuery = "Support\n\nType your question or issue (include Order ID if you have one):",
            AskSubFreq = "Subscription\n\nChoose frequency:\n1. Daily\n2. Alternate Days\n3. Weekly",
            QueryReceived = "Thank you. Your query has been sent to our team. We will reply shortly.\n\nReply MENU for options.",
            OrderConfirmedFooter = "Reply 5 to track or MENU for options.",
            DeliveredFooter = "Reply 3 to reorder or MENU for options.",
        },
    };

    public async Task<ChatbotConfig> GetAsync()
    {
        if (_cache.TryGetValue(CacheKey, out ChatbotConfig? cached) && cached is not null)
            return cached;

        var defaults = CreateDefaults();
        try
        {
            await using var conn = await _dataSource.OpenConnectionAsync();
            await using var cmd = new NpgsqlCommand("""
                SELECT brand_name, brand_tagline, track_url, main_menu_header, main_menu_footer,
                       main_menu_options_json, can_sizes_json, time_slots_json, payment_modes_json,
                       prompts_json, updated_at
                FROM chatbot_settings
                WHERE id = 1
                """, conn);
            await using var reader = await cmd.ExecuteReaderAsync();
            if (await reader.ReadAsync())
            {
                var cfg = new ChatbotConfig
                {
                    BrandName = NonEmpty(reader.IsDBNull(0) ? null : reader.GetString(0), defaults.BrandName),
                    BrandTagline = reader.IsDBNull(1) ? defaults.BrandTagline : reader.GetString(1),
                    TrackUrl = reader.IsDBNull(2) ? string.Empty : reader.GetString(2),
                    MainMenuHeader = reader.IsDBNull(3) ? string.Empty : reader.GetString(3),
                    MainMenuFooter = NonEmpty(reader.IsDBNull(4) ? null : reader.GetString(4), defaults.MainMenuFooter),
                    MainMenuOptions = DeserializeOrDefault(reader.IsDBNull(5) ? null : reader.GetString(5), defaults.MainMenuOptions),
                    CanSizes = DeserializeOrDefault(reader.IsDBNull(6) ? null : reader.GetString(6), defaults.CanSizes),
                    TimeSlots = DeserializeOrDefault(reader.IsDBNull(7) ? null : reader.GetString(7), defaults.TimeSlots),
                    PaymentModes = DeserializeOrDefault(reader.IsDBNull(8) ? null : reader.GetString(8), defaults.PaymentModes),
                    Prompts = DeserializePrompts(reader.IsDBNull(9) ? null : reader.GetString(9), defaults.Prompts),
                    UpdatedAt = reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10).ToString("O"),
                };
                _cache.Set(CacheKey, cfg, TimeSpan.FromMinutes(10));
                return cfg;
            }
        }
        catch
        {
            // Fall back cleanly to defaults if table isn't ready yet
        }

        _cache.Set(CacheKey, defaults, TimeSpan.FromMinutes(2));
        return defaults;
    }

    public async Task<ChatbotConfig> SaveAsync(ChatbotConfig input)
    {
        var defaults = CreateDefaults();
        var clean = new ChatbotConfig
        {
            BrandName = NonEmpty(input.BrandName, defaults.BrandName).Trim(),
            BrandTagline = (input.BrandTagline ?? string.Empty).Trim(),
            TrackUrl = (input.TrackUrl ?? string.Empty).Trim(),
            MainMenuHeader = (input.MainMenuHeader ?? string.Empty).Trim(),
            MainMenuFooter = (input.MainMenuFooter ?? defaults.MainMenuFooter).Trim(),
            MainMenuOptions = input.MainMenuOptions is { Count: > 0 } ? input.MainMenuOptions : defaults.MainMenuOptions,
            CanSizes = input.CanSizes is { Count: > 0 } ? input.CanSizes : defaults.CanSizes,
            TimeSlots = input.TimeSlots is { Count: > 0 } ? input.TimeSlots : defaults.TimeSlots,
            PaymentModes = input.PaymentModes is { Count: > 0 } ? input.PaymentModes : defaults.PaymentModes,
            Prompts = input.Prompts ?? defaults.Prompts,
        };

        var now = DateTimeOffset.UtcNow;
        await using var conn = await _dataSource.OpenConnectionAsync();
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO chatbot_settings (
                id, brand_name, brand_tagline, track_url, main_menu_header, main_menu_footer,
                main_menu_options_json, can_sizes_json, time_slots_json, payment_modes_json,
                prompts_json, updated_at
            )
            VALUES (
                1, @brand, @tagline, @track, @header, @footer,
                @menu, @sizes, @slots, @payments, @prompts, @now
            )
            ON CONFLICT (id) DO UPDATE SET
                brand_name = EXCLUDED.brand_name,
                brand_tagline = EXCLUDED.brand_tagline,
                track_url = EXCLUDED.track_url,
                main_menu_header = EXCLUDED.main_menu_header,
                main_menu_footer = EXCLUDED.main_menu_footer,
                main_menu_options_json = EXCLUDED.main_menu_options_json,
                can_sizes_json = EXCLUDED.can_sizes_json,
                time_slots_json = EXCLUDED.time_slots_json,
                payment_modes_json = EXCLUDED.payment_modes_json,
                prompts_json = EXCLUDED.prompts_json,
                updated_at = EXCLUDED.updated_at
            """, conn);
        cmd.Parameters.AddWithValue("brand", clean.BrandName);
        cmd.Parameters.AddWithValue("tagline", clean.BrandTagline);
        cmd.Parameters.AddWithValue("track", clean.TrackUrl);
        cmd.Parameters.AddWithValue("header", clean.MainMenuHeader);
        cmd.Parameters.AddWithValue("footer", clean.MainMenuFooter);
        cmd.Parameters.AddWithValue("menu", JsonSerializer.Serialize(clean.MainMenuOptions));
        cmd.Parameters.AddWithValue("sizes", JsonSerializer.Serialize(clean.CanSizes));
        cmd.Parameters.AddWithValue("slots", JsonSerializer.Serialize(clean.TimeSlots));
        cmd.Parameters.AddWithValue("payments", JsonSerializer.Serialize(clean.PaymentModes));
        cmd.Parameters.AddWithValue("prompts", JsonSerializer.Serialize(clean.Prompts));
        cmd.Parameters.AddWithValue("now", now);
        await cmd.ExecuteNonQueryAsync();

        clean.UpdatedAt = now.ToString("O");
        _cache.Set(CacheKey, clean, TimeSpan.FromMinutes(10));
        return clean;
    }

    public async Task<ChatbotConfig> ResetAsync()
    {
        _cache.Remove(CacheKey);
        return await SaveAsync(CreateDefaults());
    }

    public void Invalidate() => _cache.Remove(CacheKey);

    public static string BuildMainMenu(ChatbotConfig cfg)
    {
        var enabled = cfg.MainMenuOptions.Where(o => o.Enabled).ToList();
        var lines = new List<string> { cfg.BrandName };
        if (!string.IsNullOrWhiteSpace(cfg.BrandTagline))
            lines.Add(cfg.BrandTagline);
        if (!string.IsNullOrWhiteSpace(cfg.MainMenuHeader))
        {
            lines.Add(string.Empty);
            lines.Add(cfg.MainMenuHeader);
        }
        lines.Add(string.Empty);
        foreach (var opt in enabled)
            lines.Add(FormatMenuLine(opt));

        if (!string.IsNullOrWhiteSpace(cfg.MainMenuFooter))
        {
            lines.Add(string.Empty);
            lines.Add(cfg.MainMenuFooter);
        }

        return string.Join("\n", lines);
    }

    public static string BuildCanSizeMenu(ChatbotConfig cfg)
    {
        var enabled = cfg.CanSizes.Where(c => c.Enabled).ToList();
        var lines = new List<string> { "Choose pack size:" };
        lines.Add(string.Empty);
        foreach (var c in enabled)
            lines.Add($"{c.Key}. {c.Name} - Rs.{c.Price}");
        lines.Add(string.Empty);
        lines.Add($"Reply {string.Join(", ", enabled.Select(c => c.Key))}");
        return string.Join("\n", lines);
    }

    public static string BuildTimeSlotMenu(ChatbotConfig cfg)
    {
        var enabled = cfg.TimeSlots.Where(t => t.Enabled).ToList();
        var lines = new List<string> { "Choose delivery time:" };
        lines.Add(string.Empty);
        foreach (var t in enabled)
            lines.Add($"{t.Key}. {t.Label}");
        lines.Add(string.Empty);
        lines.Add($"Reply {enabled.FirstOrDefault()?.Key ?? "1"} to {enabled.LastOrDefault()?.Key ?? "5"}");
        return string.Join("\n", lines);
    }

    public static string BuildPaymentMenu(ChatbotConfig cfg, string canSize, int canCount, string prefDate, string prefTime, double total)
    {
        var enabled = cfg.PaymentModes.Where(p => p.Enabled).ToList();
        var lines = new List<string>
        {
            $"Order: {canCount} x {canSize}",
            $"Slot: {prefDate}, {prefTime}",
            $"Total: Rs.{total}",
            string.Empty,
            "Choose payment:",
        };
        foreach (var p in enabled)
            lines.Add($"{p.Key}. {p.Label}");
        return string.Join("\n", lines);
    }

    public static string ResolveTrackUrl(ChatbotConfig cfg)
    {
        if (!string.IsNullOrWhiteSpace(cfg.TrackUrl))
            return cfg.TrackUrl.Trim();
        var site = Environment.GetEnvironmentVariable("WAM_GATEWAY_WEBSITE")?.Trim();
        return (string.IsNullOrWhiteSpace(site) ? "https://pure.v4vs.com" : site).TrimEnd('/') + "/#track";
    }

    private static string FormatMenuLine(ChatbotMenuOption o)
    {
        var sub = string.IsNullOrWhiteSpace(o.Sublabel) ? string.Empty : $" ({o.Sublabel.Trim()})";
        return $"{o.Key}. {o.Label}{sub}";
    }

    private static string NonEmpty(string? value, string fallback) =>
        string.IsNullOrWhiteSpace(value) ? fallback : value;

    private static List<T> DeserializeOrDefault<T>(string? json, List<T> fallback)
    {
        if (string.IsNullOrWhiteSpace(json)) return fallback;
        try
        {
            var parsed = JsonSerializer.Deserialize<List<T>>(json);
            return parsed is { Count: > 0 } ? parsed : fallback;
        }
        catch
        {
            return fallback;
        }
    }

    private static ChatbotPromptsConfig DeserializePrompts(string? json, ChatbotPromptsConfig fallback)
    {
        if (string.IsNullOrWhiteSpace(json)) return fallback;
        try
        {
            var p = JsonSerializer.Deserialize<ChatbotPromptsConfig>(json);
            if (p is null) return fallback;
            return new ChatbotPromptsConfig
            {
                AskNameHome = NonEmpty(p.AskNameHome, fallback.AskNameHome),
                AskNameCommercial = NonEmpty(p.AskNameCommercial, fallback.AskNameCommercial),
                AskPhone = NonEmpty(p.AskPhone, fallback.AskPhone),
                AskAddressHome = NonEmpty(p.AskAddressHome, fallback.AskAddressHome),
                AskAddressCommercial = NonEmpty(p.AskAddressCommercial, fallback.AskAddressCommercial),
                AskArea = NonEmpty(p.AskArea, fallback.AskArea),
                AskPincode = NonEmpty(p.AskPincode, fallback.AskPincode),
                AskLandmark = NonEmpty(p.AskLandmark, fallback.AskLandmark),
                AskDate = NonEmpty(p.AskDate, fallback.AskDate),
                AskQuery = NonEmpty(p.AskQuery, fallback.AskQuery),
                AskSubFreq = NonEmpty(p.AskSubFreq, fallback.AskSubFreq),
                QueryReceived = NonEmpty(p.QueryReceived, fallback.QueryReceived),
                OrderConfirmedFooter = NonEmpty(p.OrderConfirmedFooter, fallback.OrderConfirmedFooter),
                DeliveredFooter = NonEmpty(p.DeliveredFooter, fallback.DeliveredFooter),
            };
        }
        catch
        {
            return fallback;
        }
    }
}
