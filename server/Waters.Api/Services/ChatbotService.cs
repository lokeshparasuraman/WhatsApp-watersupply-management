using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Api.Services;

public sealed class ChatbotDraft
{
    [JsonPropertyName("orderType")] public string? OrderType { get; set; }
    [JsonPropertyName("isSubscription")] public bool? IsSubscription { get; set; }
    [JsonPropertyName("frequency")] public string? Frequency { get; set; }
    [JsonPropertyName("customerName")] public string? CustomerName { get; set; }
    [JsonPropertyName("contactPhone")] public string? ContactPhone { get; set; }
    [JsonPropertyName("festivalName")] public string? FestivalName { get; set; }
    [JsonPropertyName("peopleCount")] public int? PeopleCount { get; set; }
    [JsonPropertyName("canSize")] public string? CanSize { get; set; }
    [JsonPropertyName("canCount")] public int? CanCount { get; set; }
    [JsonPropertyName("address")] public string? Address { get; set; }
    [JsonPropertyName("areaName")] public string? AreaName { get; set; }
    [JsonPropertyName("pincode")] public string? Pincode { get; set; }
    [JsonPropertyName("landmark")] public string? Landmark { get; set; }
    [JsonPropertyName("lat")] public double? Lat { get; set; }
    [JsonPropertyName("lng")] public double? Lng { get; set; }
    [JsonPropertyName("preferredDate")] public string? PreferredDate { get; set; }
    [JsonPropertyName("preferredTime")] public string? PreferredTime { get; set; }
    [JsonPropertyName("paymentMode")] public string? PaymentMode { get; set; }
}

public sealed record InboundLocation(double Lat, double Lng, string? Name = null, string? Address = null);

public sealed record ChatbotReply(string Reply, string State, string? CreatedOrderCode = null);

public sealed partial class ChatbotService
{
    private static readonly IReadOnlyDictionary<string, string> CanSizes = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["1"] = "20L Can",
        ["2"] = "10L Can",
        ["3"] = "5L Jar",
        ["4"] = "1L Case (12)",
    };

    private static readonly IReadOnlyDictionary<string, string> TimeSlots = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["1"] = "07:00 AM - 09:00 AM",
        ["2"] = "09:00 AM - 11:00 AM",
        ["3"] = "11:00 AM - 01:00 PM",
        ["4"] = "02:00 PM - 04:00 PM",
        ["5"] = "04:00 PM - 06:00 PM",
    };

    private static readonly IReadOnlyDictionary<string, string> PaymentModes = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["1"] = "upi",
        ["2"] = "cod",
        ["3"] = "wallet",
    };

    private static readonly HashSet<string> ResetKeywords = new(StringComparer.Ordinal)
    {
        "hi", "hello", "hey", "menu", "start", "restart"
    };

    private readonly IWatersRepository _repo;
    private readonly IWhatsAppService _whatsApp;
    private readonly IRealtimeNotifier _realtime;
    private readonly ChatbotSettingsService _settings;

    public ChatbotService(
        IWatersRepository repo,
        IWhatsAppService whatsApp,
        IRealtimeNotifier realtime,
        ChatbotSettingsService settings)
    {
        _repo = repo;
        _whatsApp = whatsApp;
        _realtime = realtime;
        _settings = settings;
    }

    private static string TrackBaseUrl()
    {
        var site = Environment.GetEnvironmentVariable("WAM_GATEWAY_WEBSITE")?.Trim();
        return (string.IsNullOrWhiteSpace(site) ? "https://pure.v4vs.com" : site).TrimEnd('/') + "/#track";
    }

    public static string MainMenuText() =>
        ChatbotSettingsService.BuildMainMenu(ChatbotSettingsService.CreateDefaults());

    private async Task<string> BuildLiveMainMenuAsync() =>
        ChatbotSettingsService.BuildMainMenu(await _settings.GetAsync());

    public async Task<ChatbotReply> HandleIncomingMessageAsync(string from, string rawText, InboundLocation? location = null)
    {
        var text = (rawText ?? string.Empty).Trim();
        var lower = text.ToLowerInvariant();

        var logText = location is not null
            ? (string.IsNullOrEmpty(text)
                ? $"[Location Shared: {location.Name ?? location.Address ?? $"{location.Lat:F5}, {location.Lng:F5}"}]"
                : $"{text} [Location: {location.Lat:F5}, {location.Lng:F5}]")
            : text;
        await _whatsApp.LogInboundWhatsAppMessageAsync(from, logText);

        var (currentState, draft) = await GetSessionAsync(from);

        // Always capture shared WhatsApp location pins into the active order draft
        if (location is not null)
        {
            draft.Lat = location.Lat;
            draft.Lng = location.Lng;
            var locLabel = string.Join(", ",
                new[] { location.Name?.Trim(), location.Address?.Trim() }
                    .Where(s => !string.IsNullOrWhiteSpace(s)));
            if (string.IsNullOrWhiteSpace(locLabel))
                locLabel = $"Pinned Location ({location.Lat:F5}, {location.Lng:F5})";

            if (currentState is "ASK_ADDRESS" or "ASK_SAVED_ADDRESS")
            {
                draft.Address = locLabel;
                await SaveSessionAsync(from, "ASK_AREA", draft);
                var reply = $"Location pin received!\nSaved Address: {locLabel}\n\nEnter your Area / Locality Name (e.g. Indiranagar, Koramangala, Whitefield):";
                await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
                return new ChatbotReply(reply, "ASK_AREA");
            }

            if (string.IsNullOrWhiteSpace(text))
            {
                await SaveSessionAsync(from, currentState, draft);
                var confirmPin = $"Location pin saved ({locLabel})! I will attach this exact GPS location to your delivery.";
                await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = confirmPin });
                return new ChatbotReply(confirmPin, currentState);
            }
        }

        // 1-Tap Repeat shortcut anywhere
        if (lower is "repeat" or "reorder")
        {
            await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
            var repeatRes = await RepeatLastOrderAsync(from);
            return new ChatbotReply(repeatRes.Reply, "AWAIT_MENU", repeatRes.CreatedOrderCode);
        }

        // Live GPS Tracking shortcut anywhere
        if (lower is "track" or "live" or "gps" or "where")
        {
            await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
            return await HandleMenuSelectionAsync(from, "3", "track", new ChatbotDraft());
        }

        // Global reset commands
        if (ResetKeywords.Contains(lower))
        {
            await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
            var menu = await BuildLiveMainMenuAsync();
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = menu });
            return new ChatbotReply(menu, "AWAIT_MENU");
        }

        if (currentState is "MENU" or "AWAIT_MENU")
        {
            return await HandleMenuSelectionAsync(from, text, lower, draft);
        }

        return currentState switch
        {
            "ASK_CANCEL_CODE" => await HandleCancelCodeAsync(from, text),
            "ASK_SUB_FREQ" => await HandleSubFreqAsync(from, text, lower, draft),
            "ASK_QUERY" => await HandleQueryAsync(from, text),
            "ASK_NAME" => await HandleNameAsync(from, text, draft),
            "ASK_CONTACT_PHONE" => await HandleContactPhoneAsync(from, text, lower, draft),
            "ASK_FESTIVAL_NAME" => await HandleFestivalNameAsync(from, text, draft),
            "ASK_PEOPLE_COUNT" => await HandlePeopleCountAsync(from, text, draft),
            "ASK_CAN_SIZE" => await HandleCanSizeAsync(from, text, lower, draft),
            "ASK_CAN_COUNT" => await HandleCanCountAsync(from, text, draft),
            "ASK_SAVED_ADDRESS" => await HandleSavedAddressSelectionAsync(from, text, lower, draft),
            "ASK_ADDRESS" => await HandleAddressAsync(from, text, draft),
            "ASK_AREA" => await HandleAreaAsync(from, text, draft),
            "ASK_PINCODE" => await HandlePincodeAsync(from, text, draft),
            "ASK_LANDMARK" => await HandleLandmarkAsync(from, text, draft),
            "ASK_DATE" => await HandleDateAsync(from, text, lower, draft),
            "ASK_TIME" => await HandleTimeAsync(from, text, draft),
            "ASK_PAYMENT" => await HandlePaymentAsync(from, text, lower, draft),
            _ => await SendFallbackMenuAsync(from),
        };
    }

    private async Task<ChatbotReply> HandleMenuSelectionAsync(string from, string text, string lower, ChatbotDraft draft)
    {
        var cfg = await _settings.GetAsync();
        var matchedOpt = cfg.MainMenuOptions.FirstOrDefault(o =>
            o.Enabled && string.Equals(o.Key.Trim(), text.Trim(), StringComparison.OrdinalIgnoreCase));
        var action = matchedOpt?.Action?.Trim().ToLowerInvariant();

        if (action == "home" || (action is null && (text == "1" || lower.Contains("home") || lower.Contains("book"))))
        {
            draft.OrderType = "home";
            draft.IsSubscription = false;
            await SaveSessionAsync(from, "ASK_NAME", draft);
            var reply = cfg.Prompts.AskNameHome;
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
            return new ChatbotReply(reply, "ASK_NAME");
        }

        if (action == "commercial" || (action is null && (text == "2" || lower.Contains("commercial") || lower.Contains("office") || lower.Contains("bulk"))))
        {
            draft.OrderType = "commercial";
            draft.IsSubscription = false;
            await SaveSessionAsync(from, "ASK_NAME", draft);
            var reply = cfg.Prompts.AskNameCommercial;
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
            return new ChatbotReply(reply, "ASK_NAME");
        }

        if (action == "track" || (action is null && (text == "3" || lower.Contains("track") || lower.Contains("active") || lower.Contains("status"))))
        {
            var orders = await _repo.GetActiveOrdersByWhatsappAsync(from, 5);
            var cust = await _repo.GetCustomerByWhatsappAsync(from);
            var ledgerLine = cust is not null
                ? $"\n\n🧾 *Account Summary*\nCans Held: *{cust.CansHeld}* · Deposit: *₹{cust.DepositAmount}* · Wallet: *₹{cust.WalletBalance}*"
                : string.Empty;

            var body = orders.Count == 0
                ? $"📍 *Live Order Tracking*\n━━━━━━━━━━━━━━━━━━\nYou have no active orders right now for {from}.\n\n👉 Reply *1* for Home Order or *2* for Commercial Order."
                : "📍 *Your Active Orders & Live GPS*\n━━━━━━━━━━━━━━━━━━\n\n" +
                  string.Join("\n\n", orders.Select(o =>
                  {
                      var label = OrderStatuses.Labels.TryGetValue(o.Status, out var l) ? l : o.Status;
                      var statusIcon = o.Status switch
                      {
                          OrderStatuses.OutForDelivery => "🏠",
                          OrderStatuses.InTransit => "🚚",
                          OrderStatuses.Picked => "📦",
                          _ => "🕒",
                      };
                      var eta = !string.IsNullOrWhiteSpace(o.EtaTime) ? $" · ETA *{o.EtaTime}*" : string.Empty;
                      var partner = !string.IsNullOrWhiteSpace(o.AgentName) ? $"\n🚚 Partner: {o.AgentName}" : string.Empty;
                      return $"{statusIcon} *{o.OrderCode}* ({(o.OrderType == "commercial" ? "Commercial" : "Home")})\n" +
                             $"📦 {o.CanCount} × {o.CanSize}\n" +
                             $"Status: *{label}*{eta}{partner}\n" +
                             $"📅 {o.PreferredDate} · {o.PreferredTime}";
                  })) +
                  $"\n\n━━━━━━━━━━━━━━━━━━\n🗺️ *Open Live GPS Map:*\n{ChatbotSettingsService.ResolveTrackUrl(cfg)}\n\n_Reply *CANCEL* to cancel · *MENU* for options_";

            var reply = body + ledgerLine;
            await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
            return new ChatbotReply(reply, "AWAIT_MENU");
        }

        if (action == "cancel" || (action is null && (text == "7" || lower.StartsWith("cancel", StringComparison.Ordinal))))
        {
            var activeOrders = await _repo.GetActiveOrdersByWhatsappAsync(from, 5);
            if (activeOrders.Count == 0)
            {
                const string noneReply = "You have no active orders to cancel right now.\nReply \"Menu\" for options.";
                await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
                await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = noneReply });
                return new ChatbotReply(noneReply, "AWAIT_MENU");
            }

            var match = OrderCodeRegex().Match(text);
            if (match.Success)
            {
                var target = activeOrders.FirstOrDefault(o =>
                    string.Equals(o.OrderCode, match.Value, StringComparison.OrdinalIgnoreCase));
                if (target is not null)
                {
                    await _repo.CancelOrderAsync(target.Id, "Cancelled by customer in WhatsApp", DateTimeOffset.UtcNow);
                    await _realtime.NotifyOrderChangedAsync("cancelled", target.Id, target.OrderCode, OrderStatuses.Cancelled, target.AssignedAgentId);
                    var reply = $"Order {target.OrderCode} ({target.CanCount} × {target.CanSize}) has been cancelled.\nReply \"Menu\" anytime.";
                    await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
                    await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
                    {
                        To = from,
                        Body = reply,
                        MessageType = "status_update",
                        OrderCode = target.OrderCode,
                    });
                    return new ChatbotReply(reply, "AWAIT_MENU");
                }
            }

            await SaveSessionAsync(from, "ASK_CANCEL_CODE", new ChatbotDraft());
            var listReply =
                $"Select an Active Order to Cancel (reply with Order ID, e.g. {activeOrders[0].OrderCode}):\n\n" +
                string.Join("\n", activeOrders.Select(o =>
                {
                    var label = OrderStatuses.Labels.TryGetValue(o.Status, out var l) ? l : o.Status;
                    return $"• {o.OrderCode} — {o.CanCount} × {o.CanSize} ({label}, {o.PreferredDate})";
                })) +
                "\n\nOr reply \"Menu\" to keep your orders.";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = listReply });
            return new ChatbotReply(listReply, "ASK_CANCEL_CODE");
        }

        if (action == "support" || (action is null && (text == "4" || lower.Contains("query") || lower.Contains("alert") || lower.Contains("help"))))
        {
            await SaveSessionAsync(from, "ASK_QUERY", new ChatbotDraft());
            var reply = cfg.Prompts.AskQuery;
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
            return new ChatbotReply(reply, "ASK_QUERY");
        }

        if (action == "repeat" || (action is null && text == "5"))
        {
            await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
            var res = await RepeatLastOrderAsync(from);
            return new ChatbotReply(res.Reply, "AWAIT_MENU", res.CreatedOrderCode);
        }

        if (action == "subscription" || (action is null && (text == "6" || lower.Contains("sub"))))
        {
            draft.OrderType = "home";
            draft.IsSubscription = true;
            await SaveSessionAsync(from, "ASK_SUB_FREQ", draft);
            var reply = cfg.Prompts.AskSubFreq;
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
            return new ChatbotReply(reply, "ASK_SUB_FREQ");
        }

        return await SendFallbackMenuAsync(from);
    }

    private async Task<ChatbotReply> HandleCancelCodeAsync(string from, string text)
    {
        var code = text.ToUpperInvariant();
        var order = await _repo.GetActiveOrderByWhatsappAndCodeAsync(from, code);
        if (order is null)
        {
            var errReply = $"Could not find an active order with ID \"{text}\". Please enter a valid active Order ID (e.g. AQ-100001) or reply \"Menu\":";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_CANCEL_CODE");
        }

        await _repo.CancelOrderAsync(order.Id, "Cancelled by customer in WhatsApp", DateTimeOffset.UtcNow);
        await _realtime.NotifyOrderChangedAsync("cancelled", order.Id, order.OrderCode, OrderStatuses.Cancelled, order.AssignedAgentId);
        await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());

        var reply =
            $"Order Cancelled — {order.OrderCode}\n" +
            $"Your order ({order.CanCount} × {order.CanSize}) has been cancelled.\n" +
            $"Reply \"Menu\" anytime to place a new order.";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = from,
            Body = reply,
            MessageType = "status_update",
            OrderCode = order.OrderCode,
        });
        return new ChatbotReply(reply, "AWAIT_MENU");
    }

    private async Task<ChatbotReply> HandleSubFreqAsync(string from, string text, string lower, ChatbotDraft draft)
    {
        string? chosen = text switch
        {
            "1" => "daily",
            "2" => "alternate",
            "3" => "weekly",
            _ => lower is "daily" or "alternate" or "weekly" ? lower : null,
        };

        if (chosen is null)
        {
            const string errReply = "Reply 1 (Daily), 2 (Alternate Days), or 3 (Weekly):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_SUB_FREQ");
        }

        draft.Frequency = chosen;
        await SaveSessionAsync(from, "ASK_NAME", draft);
        var reply = $"Frequency set to {chosen.ToUpperInvariant()}.\n\nPlease enter your Name:";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_NAME");
    }

    private async Task<ChatbotReply> HandleQueryAsync(string from, string text)
    {
        var orderMatch = OrderCodeRegex().Match(text);
        var lastOrder = await _repo.GetLastOrderByWhatsappAsync(from);

        var alertId = await _repo.CreateAlertAsync(new CustomerAlertRecord
        {
            WhatsappNumber = from,
            CustomerName = lastOrder?.CustomerName ?? "WhatsApp Customer",
            OrderCode = orderMatch.Success ? orderMatch.Value.ToUpperInvariant() : lastOrder?.OrderCode,
            Message = text,
        });
        await _realtime.NotifyAlertChangedAsync("created", alertId, "open");

        await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
        const string reply =
            "Alert Received!\n\n" +
            "Your query has been sent to Sree Shakthi Support. We will reply right here shortly.\n\n" +
            "Reply \"Menu\" anytime.";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "AWAIT_MENU");
    }

    private async Task<ChatbotReply> HandleNameAsync(string from, string text, ChatbotDraft draft)
    {
        var name = text.Trim();
        if (name.Length < 2)
        {
            const string errReply = "Please enter a valid name (at least 2 characters):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_NAME");
        }
        draft.CustomerName = name;
        await SaveSessionAsync(from, "ASK_CONTACT_PHONE", draft);
        var reply =
            $"👋 Thanks, *{draft.CustomerName}*!\n" +
            "━━━━━━━━━━━━━━━━━━\n" +
            "Step 2/6 · *Delivery Phone Number*\n\n" +
            $"Enter your 10-digit mobile number for delivery updates\n" +
            $"👉 _Or reply *SAME* to use {from}_";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_CONTACT_PHONE");
    }

    private async Task<ChatbotReply> HandleContactPhoneAsync(string from, string text, string lower, ChatbotDraft draft)
    {
        if (lower == "same")
        {
            draft.ContactPhone = from;
        }
        else if (GeoHelper.TryNormalizeTenDigitPhone(text, out var normalized))
        {
            draft.ContactPhone = normalized;
        }
        else
        {
            const string errReply = "Please enter a valid 10-digit phone number (or reply \"same\"):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_CONTACT_PHONE");
        }

        if (draft.OrderType == "commercial")
        {
            await SaveSessionAsync(from, "ASK_FESTIVAL_NAME", draft);
            const string commercialReply = "What is the Business / Office / Commercial Site Name? (e.g. Tech Park, Hotel, Shop, Hospital):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = commercialReply });
            return new ChatbotReply(commercialReply, "ASK_FESTIVAL_NAME");
        }

        await SaveSessionAsync(from, "ASK_CAN_SIZE", draft);
        var cfg = await _settings.GetAsync();
        var reply = ChatbotSettingsService.BuildCanSizeMenu(cfg);
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_CAN_SIZE");
    }

    private async Task<ChatbotReply> HandleFestivalNameAsync(string from, string text, ChatbotDraft draft)
    {
        draft.FestivalName = text;
        await SaveSessionAsync(from, "ASK_PEOPLE_COUNT", draft);
        var reply = $"Approximately how many staff / people at \"{draft.FestivalName}\"? (e.g. 100):";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_PEOPLE_COUNT");
    }

    private async Task<ChatbotReply> HandlePeopleCountAsync(string from, string text, ChatbotDraft draft)
    {
        var digits = GeoHelper.ExtractDigits(text);
        if (!int.TryParse(digits, out var people) || people < 1)
        {
            const string errReply = "Please enter a valid number of people (e.g. 150):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_PEOPLE_COUNT");
        }

        draft.PeopleCount = people;
        var suggestedCans = Math.Max(5, (int)Math.Ceiling(people / 8.0));
        await SaveSessionAsync(from, "ASK_CAN_SIZE", draft);

        var reply =
            $"Noted: {people} guests (Recommended: ~{suggestedCans} × 20L cans).\n\n" +
            "Choose Can Size:\n1. 20L Can (₹45)\n2. 10L Can (₹30)\n3. 5L Jar (₹25)\n4. 1L Case x12 (₹120)";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_CAN_SIZE");
    }

    private async Task<ChatbotReply> HandleCanSizeAsync(string from, string text, string lower, ChatbotDraft draft)
    {
        var cfg = await _settings.GetAsync();
        var enabledSizes = cfg.CanSizes.Where(c => c.Enabled).ToList();
        var chosenOpt = enabledSizes.FirstOrDefault(c => string.Equals(c.Key, text.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? enabledSizes.FirstOrDefault(c => c.Name.Contains(lower, StringComparison.OrdinalIgnoreCase));
        var chosen = chosenOpt?.Name;
        if (chosen is null && CanSizes.TryGetValue(text, out var fallbackChosen))
            chosen = fallbackChosen;

        if (chosen is null)
        {
            var errReply = "Please reply with a valid option:\n\n" + ChatbotSettingsService.BuildCanSizeMenu(cfg);
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_CAN_SIZE");
        }

        draft.CanSize = chosen;
        await SaveSessionAsync(from, "ASK_CAN_COUNT", draft);
        var hint = draft.PeopleCount.HasValue
            ? $" (Suggested: {Math.Max(5, (int)Math.Ceiling(draft.PeopleCount.Value / 8.0))})"
            : string.Empty;
        var reply = $"How many {chosen}s do you need?{hint}";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_CAN_COUNT");
    }

    private async Task<ChatbotReply> HandleCanCountAsync(string from, string text, ChatbotDraft draft)
    {
        var digits = GeoHelper.ExtractDigits(text);
        if (!int.TryParse(digits, out var count) || count < 1 || count > 5000)
        {
            const string errReply = "Please enter a valid number of cans (1 - 5000):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_CAN_COUNT");
        }

        draft.CanCount = count;

        var (_, savedAddresses) = await _repo.GetCustomerAddressesByPhoneAsync(from);
        if (savedAddresses.Count > 0)
        {
            await SaveSessionAsync(from, "ASK_SAVED_ADDRESS", draft);
            var lines = savedAddresses.Select((a, idx) =>
                $"{idx + 1}. [{a.Label}] {a.Address}, {a.AreaName} ({a.Pincode}){(a.IsDefault ? " ⭐" : string.Empty)}");
            var savedReply =
                "Choose a Saved Delivery Address (reply 1, 2... or \"NEW\" to enter a new address):\n\n" +
                string.Join("\n", lines);
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = savedReply });
            return new ChatbotReply(savedReply, "ASK_SAVED_ADDRESS");
        }

        await SaveSessionAsync(from, "ASK_ADDRESS", draft);
        var reply = draft.OrderType == "commercial"
            ? "📍 *Commercial Delivery Address*\n━━━━━━━━━━━━━━━━━━\nType your Office / Business address, *or share your WhatsApp Location pin* 📌"
            : "📍 *Home Delivery Address*\n━━━━━━━━━━━━━━━━━━\nType your House / Flat No. & Street, *or share your WhatsApp Location pin* 📌";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_ADDRESS");
    }

    private async Task<ChatbotReply> HandleSavedAddressSelectionAsync(string from, string text, string lower, ChatbotDraft draft)
    {
        if (lower == "new" || lower.Contains("new address") || lower == "other")
        {
            await SaveSessionAsync(from, "ASK_ADDRESS", draft);
            var askNew = draft.OrderType == "commercial"
                ? "Please enter the new Commercial / Business Delivery Address (or share your WhatsApp Location pin):"
                : "Please enter your new Delivery Address (House/Flat No, Street) or share your WhatsApp Location pin:";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = askNew });
            return new ChatbotReply(askNew, "ASK_ADDRESS");
        }

        var (_, savedAddresses) = await _repo.GetCustomerAddressesByPhoneAsync(from);
        if (int.TryParse(GeoHelper.ExtractDigits(text), out var idx) && idx >= 1 && idx <= savedAddresses.Count)
        {
            var chosen = savedAddresses[idx - 1];
            draft.Address = chosen.Address;
            draft.AreaName = chosen.AreaName;
            draft.Pincode = chosen.Pincode;
            draft.Landmark = chosen.Landmark;

            if (draft.IsSubscription == true)
            {
                draft.PreferredDate = DateTimeOffset.UtcNow.AddDays(1).ToString("yyyy-MM-dd");
                await SaveSessionAsync(from, "ASK_TIME", draft);
                const string subReply =
                    "Address selected! Choose Preferred Subscription Time Slot:\n" +
                    "1. 07:00 AM - 09:00 AM\n2. 09:00 AM - 11:00 AM\n3. 11:00 AM - 01:00 PM\n4. 02:00 PM - 04:00 PM\n5. 04:00 PM - 06:00 PM";
                await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = subReply });
                return new ChatbotReply(subReply, "ASK_TIME");
            }

            await SaveSessionAsync(from, "ASK_DATE", draft);
            var today = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd");
            var tomorrow = DateTimeOffset.UtcNow.AddDays(1).ToString("yyyy-MM-dd");
            var dateReply = $"Delivering to [{chosen.Label}] {chosen.Address}.\n\nPreferred Delivery Date:\nReply \"today\" ({today}), \"tomorrow\" ({tomorrow}), or YYYY-MM-DD:";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = dateReply });
            return new ChatbotReply(dateReply, "ASK_DATE");
        }

        const string invalidReply = "Reply with the address number (e.g. 1) or \"NEW\" to enter a different address:";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = invalidReply });
        return new ChatbotReply(invalidReply, "ASK_SAVED_ADDRESS");
    }

    private async Task<ChatbotReply> HandleAddressAsync(string from, string text, ChatbotDraft draft)
    {
        draft.Address = text;
        await SaveSessionAsync(from, "ASK_AREA", draft);
        const string reply = "Enter your Area / Locality Name (e.g. Indiranagar, Koramangala, Whitefield, Jayanagar):";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_AREA");
    }

    private async Task<ChatbotReply> HandleAreaAsync(string from, string text, ChatbotDraft draft)
    {
        draft.AreaName = text;
        await SaveSessionAsync(from, "ASK_PINCODE", draft);
        const string reply = "Enter your 6-digit Pincode (e.g. 560038):";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_PINCODE");
    }

    private async Task<ChatbotReply> HandlePincodeAsync(string from, string text, ChatbotDraft draft)
    {
        var pin = GeoHelper.ExtractDigits(text);
        if (pin.Length is < 5 or > 6)
        {
            const string errReply = "Please enter a valid 6-digit Pincode (e.g. 560038):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_PINCODE");
        }

        draft.Pincode = pin;
        await SaveSessionAsync(from, "ASK_LANDMARK", draft);
        const string reply = "Enter a nearby Landmark (e.g. Near Metro Station, Opposite Park):";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_LANDMARK");
    }

    private async Task<ChatbotReply> HandleLandmarkAsync(string from, string text, ChatbotDraft draft)
    {
        draft.Landmark = text;
        if (draft.IsSubscription == true)
        {
            draft.PreferredDate = DateTimeOffset.UtcNow.AddDays(1).ToString("yyyy-MM-dd");
            await SaveSessionAsync(from, "ASK_TIME", draft);
            const string subReply =
                "Choose Preferred Subscription Time Slot:\n" +
                "1. 07:00 AM - 09:00 AM\n2. 09:00 AM - 11:00 AM\n3. 11:00 AM - 01:00 PM\n4. 02:00 PM - 04:00 PM\n5. 04:00 PM - 06:00 PM";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = subReply });
            return new ChatbotReply(subReply, "ASK_TIME");
        }

        await SaveSessionAsync(from, "ASK_DATE", draft);
        var today = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd");
        var tomorrow = DateTimeOffset.UtcNow.AddDays(1).ToString("yyyy-MM-dd");
        var reply = $"Preferred Delivery Date:\nReply \"today\" ({today}), \"tomorrow\" ({tomorrow}), or YYYY-MM-DD:";
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_DATE");
    }

    private async Task<ChatbotReply> HandleDateAsync(string from, string text, string lower, ChatbotDraft draft)
    {
        var todayDate = DateOnly.FromDateTime(DateTime.UtcNow);
        string prefDate;
        if (lower == "today")
            prefDate = todayDate.ToString("yyyy-MM-dd");
        else if (lower == "tomorrow")
            prefDate = todayDate.AddDays(1).ToString("yyyy-MM-dd");
        else if (IsoDateRegex().IsMatch(text) &&
                 DateOnly.TryParseExact(text, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var parsed) &&
                 parsed >= todayDate)
            prefDate = parsed.ToString("yyyy-MM-dd");
        else
        {
            var errReply = $"Please reply \"today\", \"tomorrow\", or a valid future date (e.g. {todayDate.AddDays(2):yyyy-MM-dd}):";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = errReply });
            return new ChatbotReply(errReply, "ASK_DATE");
        }

        draft.PreferredDate = prefDate;
        await SaveSessionAsync(from, "ASK_TIME", draft);
        var cfg = await _settings.GetAsync();
        var reply = ChatbotSettingsService.BuildTimeSlotMenu(cfg);
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_TIME");
    }

    private async Task<ChatbotReply> HandleTimeAsync(string from, string text, ChatbotDraft draft)
    {
        var cfg = await _settings.GetAsync();
        var matchedSlot = cfg.TimeSlots.FirstOrDefault(t => t.Enabled && string.Equals(t.Key, text.Trim(), StringComparison.OrdinalIgnoreCase));
        draft.PreferredTime = matchedSlot?.Label ?? (TimeSlots.TryGetValue(text, out var slot) ? slot : text);
        await SaveSessionAsync(from, "ASK_PAYMENT", draft);
        var canName = draft.CanSize ?? "20L Can";
        var matchedCan = cfg.CanSizes.FirstOrDefault(c => string.Equals(c.Name, canName, StringComparison.OrdinalIgnoreCase));
        var unitPrice = matchedCan is not null && matchedCan.Price > 0 ? matchedCan.Price : PricingHelper.GetCanUnitPrice(canName);
        var total = unitPrice * (draft.CanCount ?? 1);
        var reply = ChatbotSettingsService.BuildPaymentMenu(
            cfg,
            canName,
            draft.CanCount ?? 1,
            draft.PreferredDate ?? "Today",
            draft.PreferredTime,
            total);
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = reply });
        return new ChatbotReply(reply, "ASK_PAYMENT");
    }

    private async Task<ChatbotReply> HandlePaymentAsync(string from, string text, string lower, ChatbotDraft draft)
    {
        var cfg = await _settings.GetAsync();
        var matchedPay = cfg.PaymentModes.FirstOrDefault(p =>
            p.Enabled && string.Equals(p.Key.Trim(), text.Trim(), StringComparison.OrdinalIgnoreCase));
        var payMode = matchedPay?.Value?.ToLowerInvariant()
            ?? (PaymentModes.TryGetValue(text, out var m)
                ? m
                : (lower is "upi" or "cod" or "wallet" ? lower : "cod"));

        draft.PaymentMode = payMode;
        var now = DateTimeOffset.UtcNow;
        var resolved = GeoHelper.ResolveCoordinates(draft.AreaName ?? string.Empty, draft.Pincode ?? string.Empty);
        var coords = draft.Lat.HasValue && draft.Lng.HasValue
            ? (Lat: draft.Lat.Value, Lng: draft.Lng.Value)
            : resolved;

        await _repo.UpsertCustomerAsync(new CustomerUpsertInput
        {
            WhatsappNumber = from,
            Name = draft.CustomerName ?? "Customer",
            Address = draft.Address ?? string.Empty,
            AreaName = draft.AreaName ?? string.Empty,
            Pincode = draft.Pincode ?? string.Empty,
            Landmark = draft.Landmark ?? string.Empty,
            Lat = coords.Lat,
            Lng = coords.Lng,
            PreferredLang = "en",
        });

        if (draft.IsSubscription == true)
        {
            var nextDate = draft.PreferredDate ?? now.AddDays(1).ToString("yyyy-MM-dd");
            var prefTime = draft.PreferredTime ?? "09:00 AM - 11:00 AM";
            var canSize = draft.CanSize ?? "20L Can";
            var canCount = draft.CanCount ?? 2;
            var freq = draft.Frequency ?? "alternate";

            await _repo.CreateSubscriptionAsync(new SubscriptionRecord
            {
                WhatsappNumber = from,
                CustomerName = draft.CustomerName ?? "Customer",
                CanSize = canSize,
                CanCount = canCount,
                Frequency = freq,
                PreferredTime = prefTime,
                Address = draft.Address ?? string.Empty,
                AreaName = draft.AreaName ?? string.Empty,
                Pincode = draft.Pincode ?? string.Empty,
                Landmark = draft.Landmark ?? string.Empty,
                PaymentMode = payMode,
                Active = 1,
                NextDeliveryDate = nextDate,
            });

            await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
            var subReply =
                "🎉 *SUBSCRIPTION ACTIVATED!*\n" +
                "━━━━━━━━━━━━━━━━━━\n" +
                $"📦 *Plan:* {canCount} × {canSize} ({freq.ToUpperInvariant()})\n" +
                $"📅 *First Delivery:* {nextDate} · {prefTime}\n" +
                $"💳 *Payment:* {payMode.ToUpperInvariant()}\n\n" +
                "Thank you for subscribing to *Sree Shakthi Waters* 💧\n" +
                "_Reply *3* to track · *MENU* for options_";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions
            {
                To = from,
                Body = subReply,
                MessageType = "status_update",
            });
            return new ChatbotReply(subReply, "AWAIT_MENU");
        }

        var size = draft.CanSize ?? "20L Can";
        var count = draft.CanCount ?? 1;
        var unitPrice = PricingHelper.GetCanUnitPrice(size);
        var totalAmount = unitPrice * count;
        var paymentStatus = payMode is "upi" or "wallet" ? "paid" : "pending";
        var prefDate = draft.PreferredDate ?? now.ToString("yyyy-MM-dd");
        var timeSlot = draft.PreferredTime ?? "09:00 AM - 11:00 AM";
        var nowIso = now.ToString("O");

        var (orderId, orderCode) = await _repo.CreateOrderAsync(new OrderRecord
        {
            OrderType = draft.OrderType ?? "home",
            OrderSource = "whatsapp",
            WhatsappNumber = from,
            ContactPhone = draft.ContactPhone ?? from,
            CustomerName = draft.CustomerName ?? "Customer",
            CanSize = size,
            CanCount = count,
            FestivalName = draft.FestivalName,
            PeopleCount = draft.PeopleCount,
            Address = draft.Address ?? string.Empty,
            AreaName = draft.AreaName ?? string.Empty,
            Pincode = draft.Pincode ?? string.Empty,
            Landmark = draft.Landmark ?? string.Empty,
            Lat = coords.Lat,
            Lng = coords.Lng,
            PreferredDate = prefDate,
            PreferredTime = timeSlot,
            Status = OrderStatuses.OrderMade,
            BookedAt = nowIso,
            UpdatedAt = nowIso,
            UnitPrice = unitPrice,
            TotalAmount = totalAmount,
            PaymentMode = payMode,
            PaymentStatus = paymentStatus,
        });

        await _realtime.NotifyOrderChangedAsync("created", orderId, orderCode, OrderStatuses.OrderMade);

        if (paymentStatus == "paid")
        {
            await _repo.InsertPaymentTransactionAsync(new PaymentTransactionRecord
            {
                OrderCode = orderCode,
                WhatsappNumber = from,
                CustomerName = draft.CustomerName ?? "Customer",
                Amount = totalAmount,
                PaymentMode = payMode,
                TxType = "order_payment",
                Status = "paid",
            });
        }

        await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());

        await _whatsApp.SendOrderStatusNotificationAsync(new OrderNotificationContext
        {
            OrderCode = orderCode,
            WhatsappNumber = from,
            ContactPhone = draft.ContactPhone ?? from,
            CustomerName = draft.CustomerName ?? "Customer",
            CanSize = size,
            CanCount = count,
            Status = OrderStatuses.OrderMade,
            PreferredDate = prefDate,
            PreferredTime = timeSlot,
            TotalAmount = totalAmount,
            PaymentMode = payMode,
            InvoiceNumber = PricingHelper.GenerateInvoiceNumber(orderCode),
        });

        return new ChatbotReply($"Order Confirmed — {orderCode}", "AWAIT_MENU", orderCode);
    }

    private async Task<ChatbotReply> SendFallbackMenuAsync(string from)
    {
        await SaveSessionAsync(from, "AWAIT_MENU", new ChatbotDraft());
        var menu = await BuildLiveMainMenuAsync();
        await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = menu });
        return new ChatbotReply(menu, "AWAIT_MENU");
    }

    private async Task<(string Reply, string? CreatedOrderCode)> RepeatLastOrderAsync(string from)
    {
        var last = await _repo.GetLastOrderByWhatsappAsync(from);
        if (last is null)
        {
            var noPrev = $"No previous order found for {from}. Reply \"1\" to place your first order!";
            await _whatsApp.SendWhatsAppMessageAsync(new SendWhatsAppOptions { To = from, Body = noPrev });
            return (noPrev, null);
        }

        var now = DateTimeOffset.UtcNow;
        var tomorrow = now.AddDays(1).ToString("yyyy-MM-dd");
        var unitPrice = PricingHelper.GetCanUnitPrice(last.CanSize);
        var totalAmount = unitPrice * last.CanCount;
        var payStatus = last.PaymentMode is "wallet" or "upi" ? "paid" : "pending";
        var nowIso = now.ToString("O");

        var (repeatOrderId, orderCode) = await _repo.CreateOrderAsync(new OrderRecord
        {
            OrderType = "home",
            OrderSource = "whatsapp",
            WhatsappNumber = from,
            ContactPhone = string.IsNullOrEmpty(last.ContactPhone) ? from : last.ContactPhone,
            CustomerName = string.IsNullOrEmpty(last.CustomerName) ? "Customer" : last.CustomerName,
            CanSize = string.IsNullOrEmpty(last.CanSize) ? "20L Can" : last.CanSize,
            CanCount = last.CanCount > 0 ? last.CanCount : 2,
            Address = last.Address,
            AreaName = last.AreaName,
            Pincode = last.Pincode,
            Landmark = last.Landmark,
            Lat = last.Lat,
            Lng = last.Lng,
            PreferredDate = tomorrow,
            PreferredTime = string.IsNullOrEmpty(last.PreferredTime) ? "09:00 AM - 11:00 AM" : last.PreferredTime,
            Status = OrderStatuses.OrderMade,
            BookedAt = nowIso,
            UpdatedAt = nowIso,
            UnitPrice = unitPrice,
            TotalAmount = totalAmount,
            PaymentMode = last.PaymentMode,
            PaymentStatus = payStatus,
        });

        await _realtime.NotifyOrderChangedAsync("created", repeatOrderId, orderCode, OrderStatuses.OrderMade);

        await _whatsApp.SendOrderStatusNotificationAsync(new OrderNotificationContext
        {
            OrderCode = orderCode,
            WhatsappNumber = from,
            ContactPhone = string.IsNullOrEmpty(last.ContactPhone) ? from : last.ContactPhone,
            CustomerName = string.IsNullOrEmpty(last.CustomerName) ? "Customer" : last.CustomerName,
            CanSize = last.CanSize,
            CanCount = last.CanCount,
            Status = OrderStatuses.OrderMade,
            PreferredDate = tomorrow,
            PreferredTime = last.PreferredTime,
            TotalAmount = totalAmount,
            PaymentMode = last.PaymentMode,
            InvoiceNumber = PricingHelper.GenerateInvoiceNumber(orderCode),
        });

        return ($"Repeat Order Confirmed — {orderCode}", orderCode);
    }

    private async Task<(string State, ChatbotDraft Draft)> GetSessionAsync(string whatsappNumber)
    {
        var row = await _repo.GetChatSessionAsync(whatsappNumber);
        if (row is null)
            return ("MENU", new ChatbotDraft());

        try
        {
            var draft = JsonSerializer.Deserialize<ChatbotDraft>(row.DraftJson) ?? new ChatbotDraft();
            return (row.State, draft);
        }
        catch
        {
            return ("MENU", new ChatbotDraft());
        }
    }

    private Task SaveSessionAsync(string whatsappNumber, string state, ChatbotDraft draft)
    {
        return _repo.UpsertChatSessionAsync(
            whatsappNumber,
            state,
            JsonSerializer.Serialize(draft),
            DateTimeOffset.UtcNow);
    }

    [GeneratedRegex(@"AQ-\d+", RegexOptions.IgnoreCase)]
    private static partial Regex OrderCodeRegex();

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}$")]
    private static partial Regex IsoDateRegex();
}
