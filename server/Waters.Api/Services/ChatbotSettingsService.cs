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
        BrandTagline = "Fresh Packaged Drinking Water · Doorstep Delivery",
        TrackUrl = string.Empty,
        MainMenuHeader = string.Empty,
        MainMenuFooter = "👉 *Reply with a number (1–7)*\n_Quick words: *REPEAT* · *TRACK* · *CANCEL* · *MENU*_",
        MainMenuOptions = new List<ChatbotMenuOption>
        {
            new() { Key = "1", Icon = "1️⃣", Label = "Home Order", Sublabel = "20L / 10L / 5L / Cases", Section = "order", Action = "home", Enabled = true },
            new() { Key = "2", Icon = "2️⃣", Label = "Commercial / Bulk", Sublabel = "Office · Shop · Events", Section = "order", Action = "commercial", Enabled = true },
            new() { Key = "3", Icon = "3️⃣", Label = "1-Tap Repeat Last Order", Sublabel = "Instant reorder", Section = "order", Action = "repeat", Enabled = true },
            new() { Key = "4", Icon = "4️⃣", Label = "Auto-Refill Subscription", Sublabel = "Daily · Alternate · Weekly", Section = "order", Action = "subscription", Enabled = true },
            new() { Key = "5", Icon = "5️⃣", Label = "Track Order & Live GPS", Sublabel = "Partner / Vehicle map", Section = "support", Action = "track", Enabled = true },
            new() { Key = "6", Icon = "6️⃣", Label = "Cancel an Active Order", Sublabel = "Before dispatch", Section = "support", Action = "cancel", Enabled = true },
            new() { Key = "7", Icon = "7️⃣", Label = "Support / Help Desk", Sublabel = "Message our team", Section = "support", Action = "support", Enabled = true },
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
            new() { Key = "1", Icon = "🌅", Label = "07:00 AM - 09:00 AM", Enabled = true },
            new() { Key = "2", Icon = "☀️", Label = "09:00 AM - 11:00 AM", Enabled = true },
            new() { Key = "3", Icon = "🌤️", Label = "11:00 AM - 01:00 PM", Enabled = true },
            new() { Key = "4", Icon = "🕑", Label = "02:00 PM - 04:00 PM", Enabled = true },
            new() { Key = "5", Icon = "🌆", Label = "04:00 PM - 06:00 PM", Enabled = true },
        },
        PaymentModes = new List<ChatbotPaymentOption>
        {
            new() { Key = "1", Value = "upi", Label = "UPI Payment Link", Enabled = true },
            new() { Key = "2", Value = "cod", Label = "Cash on Delivery (COD)", Enabled = true },
            new() { Key = "3", Value = "wallet", Label = "Prepaid Wallet", Enabled = true },
        },
        Prompts = new ChatbotPromptsConfig
        {
            AskNameHome = "🏠 *Home Water Order*\n━━━━━━━━━━━━━━━━━━\nStep 1/6 · *Your Name*\n\nPlease enter your full name:\n_Reply *MENU* anytime to restart_",
            AskNameCommercial = "🏢 *Commercial / Bulk Order*\n━━━━━━━━━━━━━━━━━━\nStep 1/8 · *Contact / Manager Name*\n\nPlease enter the contact person's name:\n_Reply *MENU* anytime to restart_",
            AskPhone = "👋 Thanks, *{name}*!\n━━━━━━━━━━━━━━━━━━\nStep 2/6 · *Delivery Phone Number*\n\nEnter your 10-digit mobile number for delivery updates\n👉 _Or reply *SAME* to use {from}_",
            AskAddressHome = "📍 *Home Delivery Address*\n━━━━━━━━━━━━━━━━━━\nType your House / Flat No. & Street, *or share your WhatsApp Location pin* 📌",
            AskAddressCommercial = "📍 *Commercial Delivery Address*\n━━━━━━━━━━━━━━━━━━\nType your Office / Business address, *or share your WhatsApp Location pin* 📌",
            AskArea = "Enter your *Area / Locality Name* (e.g. Indiranagar, Koramangala, Palacode):",
            AskPincode = "Enter your *6-digit Pincode* (e.g. 560038):",
            AskLandmark = "Enter a nearby *Landmark* (e.g. Near Metro Station, Opposite Park):",
            AskDate = "📅 *Preferred Delivery Date*\n━━━━━━━━━━━━━━━━━━\nReply *today* ({today}), *tomorrow* ({tomorrow}), or *YYYY-MM-DD*:",
            AskQuery = "💬 *Customer Support & Alerts*\n━━━━━━━━━━━━━━━━━━\nType your question, feedback, or issue below _(include Order ID if applicable, e.g. AQ-100001)_.\n\nOur team will be alerted immediately and reply right here!",
            AskSubFreq = "🔁 *Auto-Refill Subscription*\n━━━━━━━━━━━━━━━━━━\nChoose your delivery frequency:\n\n1️⃣  Daily\n2️⃣  Alternate Days\n3️⃣  Weekly\n\n👉 _Reply *1*, *2*, or *3*_",
            QueryReceived = "✅ *Alert Received!*\n\nYour message has been sent to our support team. We will reply right here shortly.\n\n_Reply *MENU* anytime._",
            OrderConfirmedFooter = "_Reply *3* to track · *REPEAT* next time · *MENU* for options_",
            DeliveredFooter = "_Reply *REPEAT* to reorder in 1 tap · *MENU* for options_",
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
        var orderOpts = cfg.MainMenuOptions.Where(o => o.Enabled && o.Section != "support");
        var supportOpts = cfg.MainMenuOptions.Where(o => o.Enabled && o.Section == "support");

        var lines = new List<string>
        {
            $"💧 *{cfg.BrandName}*"
        };
        if (!string.IsNullOrWhiteSpace(cfg.BrandTagline))
            lines.Add($"_{cfg.BrandTagline}_");
        lines.Add("━━━━━━━━━━━━━━━━━━");
        if (!string.IsNullOrWhiteSpace(cfg.MainMenuHeader))
        {
            lines.Add(cfg.MainMenuHeader);
            lines.Add(string.Empty);
        }

        var orderLines = orderOpts.Select(FormatMenuLine).ToList();
        if (orderLines.Count > 0)
        {
            lines.Add(string.Empty);
            lines.Add("🛒 *Quick Order*");
            lines.AddRange(orderLines);
        }

        var supportLines = supportOpts.Select(FormatMenuLine).ToList();
        if (supportLines.Count > 0)
        {
            lines.Add(string.Empty);
            lines.Add("📍 *Orders & Support*");
            lines.AddRange(supportLines);
        }

        lines.Add(string.Empty);
        lines.Add("━━━━━━━━━━━━━━━━━━");
        if (!string.IsNullOrWhiteSpace(cfg.MainMenuFooter))
            lines.Add(cfg.MainMenuFooter);

        return string.Join("\n", lines);
    }

    public static string BuildCanSizeMenu(ChatbotConfig cfg)
    {
        var enabled = cfg.CanSizes.Where(c => c.Enabled).ToList();
        var lines = new List<string>
        {
            "🧴 *Choose Your Pack Size*",
            "━━━━━━━━━━━━━━━━━━",
        };
        foreach (var c in enabled)
            lines.Add($"{c.Key}.  {c.Name} — *₹{c.Price}*");
        lines.Add(string.Empty);
        lines.Add($"👉 _Reply {string.Join(", ", enabled.Select(c => $"*{c.Key}*"))}_");
        return string.Join("\n", lines);
    }

    public static string BuildTimeSlotMenu(ChatbotConfig cfg)
    {
        var enabled = cfg.TimeSlots.Where(t => t.Enabled).ToList();
        var lines = new List<string>
        {
            "⏰ *Choose Delivery Slot*",
            "━━━━━━━━━━━━━━━━━━",
        };
        foreach (var t in enabled)
            lines.Add($"{t.Key}.  {t.Icon} {t.Label}");
        lines.Add(string.Empty);
        lines.Add($"👉 _Reply *{enabled.FirstOrDefault()?.Key ?? "1"}* to *{enabled.LastOrDefault()?.Key ?? "5"}*_");
        return string.Join("\n", lines);
    }

    public static string BuildPaymentMenu(ChatbotConfig cfg, string canSize, int canCount, string prefDate, string prefTime, double total)
    {
        var enabled = cfg.PaymentModes.Where(p => p.Enabled).ToList();
        var lines = new List<string>
        {
            "💳 *Confirm & Choose Payment*",
            "━━━━━━━━━━━━━━━━━━",
            $"📦 *{canCount} × {canSize}*",
            $"📅 {prefDate} · {prefTime}",
            $"💰 *Total: ₹{total}*",
            string.Empty,
        };
        foreach (var p in enabled)
            lines.Add($"{p.Key}.  {p.Label}");
        lines.Add(string.Empty);
        lines.Add($"👉 _Reply {string.Join(", ", enabled.Select(p => $"*{p.Key}*"))} to place your order_");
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
        var icon = string.IsNullOrWhiteSpace(o.Icon) ? o.Key : o.Icon.Trim();
        var sub = string.IsNullOrWhiteSpace(o.Sublabel) ? string.Empty : $" _({o.Sublabel.Trim()})_";
        return $"{icon}  {o.Label}{sub}";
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
