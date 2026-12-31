using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Api.Services;

public sealed class SendWhatsAppOptions
{
    public string To { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public string MessageType { get; set; } = "chat";
    public string? OrderCode { get; set; }
}

public sealed class OrderNotificationContext
{
    public string OrderCode { get; set; } = string.Empty;
    public string WhatsappNumber { get; set; } = string.Empty;
    public string ContactPhone { get; set; } = string.Empty;
    public string CustomerName { get; set; } = string.Empty;
    public string CanSize { get; set; } = string.Empty;
    public int CanCount { get; set; }
    public string Status { get; set; } = OrderStatuses.OrderMade;
    public string PreferredDate { get; set; } = string.Empty;
    public string PreferredTime { get; set; } = string.Empty;
    public string? AgentName { get; set; }
    public string? AgentPhone { get; set; }
    public double? TotalAmount { get; set; }
    public string? PaymentMode { get; set; }
    public string? EtaTime { get; set; }
    public string? InvoiceNumber { get; set; }
    public int? EmptyCansReturned { get; set; }
    public string? FailureReason { get; set; }
}

public interface IWhatsAppService
{
    Task<(long Id, bool DeliveredLive)> SendWhatsAppMessageAsync(SendWhatsAppOptions opts);
    Task<long> LogInboundWhatsAppMessageAsync(string from, string body);
    Task SendOrderStatusNotificationAsync(OrderNotificationContext order);
}

public sealed class WhatsAppService : IWhatsAppService
{
    private readonly IWatersRepository _repo;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IConfiguration _config;
    private readonly IRealtimeNotifier _realtime;
    private readonly ILogger<WhatsAppService> _logger;

    public WhatsAppService(
        IWatersRepository repo,
        IHttpClientFactory httpClientFactory,
        IConfiguration config,
        IRealtimeNotifier realtime,
        ILogger<WhatsAppService> logger)
    {
        _repo = repo;
        _httpClientFactory = httpClientFactory;
        _config = config;
        _realtime = realtime;
        _logger = logger;
    }

    public async Task<(long Id, bool DeliveredLive)> SendWhatsAppMessageAsync(SendWhatsAppOptions opts)
    {
        var wamUrl = GetSetting("WAM_GATEWAY_URL", "Wamithra:GatewayUrl");
        var wamKey = GetSetting("WAM_GATEWAY_API_KEY", "Wamithra:ApiKey");

        var sendRes = !string.IsNullOrWhiteSpace(wamUrl) && !string.IsNullOrWhiteSpace(wamKey)
            ? await CallWamithraGatewayAsync(wamUrl, wamKey, opts)
            : (Ok: false, ResponseId: (string?)null);

        var id = await _repo.InsertWhatsAppMessageAsync(new WhatsAppMessageRecord
        {
            WhatsappNumber = opts.To,
            Direction = "outbound",
            Body = opts.Body,
            MessageType = opts.MessageType,
            OrderCode = opts.OrderCode,
            MetaMessageId = sendRes.ResponseId,
        });

        await _realtime.NotifyWhatsAppMessageAsync(opts.To, "outbound", opts.MessageType, opts.OrderCode);

        return (id, sendRes.Ok);
    }

    public async Task<long> LogInboundWhatsAppMessageAsync(string from, string body)
    {
        var id = await _repo.InsertWhatsAppMessageAsync(new WhatsAppMessageRecord
        {
            WhatsappNumber = from,
            Direction = "inbound",
            Body = body,
            MessageType = "chat",
        });

        await _realtime.NotifyWhatsAppMessageAsync(from, "inbound", "chat");
        return id;
    }

    public async Task SendOrderStatusNotificationAsync(OrderNotificationContext order)
    {
        var trackUrl = (GetSetting("WAM_GATEWAY_WEBSITE", "Wamithra:Website") ?? "https://pure.v4vs.com").TrimEnd('/') + "/#track";
        var agentLine = !string.IsNullOrWhiteSpace(order.AgentName)
            ? $"\n🚚 *Partner:* {order.AgentName}{(!string.IsNullOrWhiteSpace(order.AgentPhone) ? $" · {order.AgentPhone}" : string.Empty)}"
            : string.Empty;
        var etaLine = !string.IsNullOrWhiteSpace(order.EtaTime)
            ? $"\n⏱️ *ETA:* {order.EtaTime}"
            : string.Empty;
        var amountLine = order.TotalAmount is > 0
            ? $"\n💰 *Total:* ₹{order.TotalAmount} ({(order.PaymentMode ?? "cod").ToUpperInvariant()})"
            : string.Empty;
        var invoiceLine = !string.IsNullOrWhiteSpace(order.InvoiceNumber)
            ? $"\n🧾 *Invoice:* {order.InvoiceNumber}"
            : string.Empty;
        var emptyLine = order.EmptyCansReturned is > 0
            ? $"\n♻️ *Empty Cans Returned:* {order.EmptyCansReturned}"
            : string.Empty;

        var body = order.Status switch
        {
            OrderStatuses.OrderMade =>
                $"✅ *ORDER CONFIRMED — {order.OrderCode}*\n" +
                $"━━━━━━━━━━━━━━━━━━\n" +
                $"Hi *{order.CustomerName}*! Your order is locked in.\n\n" +
                $"📦 *Items:* {order.CanCount} × {order.CanSize}{amountLine}\n" +
                $"📅 *Slot:* {order.PreferredDate} · {order.PreferredTime}\n\n" +
                $"📍 *Live Tracking:*\n{trackUrl}\n\n" +
                $"_Reply *3* to track · *REPEAT* next time · *MENU* for options_",
            OrderStatuses.Picked =>
                $"📦 *ORDER PICKED UP — {order.OrderCode}*\n" +
                $"━━━━━━━━━━━━━━━━━━\n" +
                $"Hi *{order.CustomerName}*, your *{order.CanCount} × {order.CanSize}* order has been loaded at our hub.{agentLine}\n\n" +
                $"📍 *Track Live:* {trackUrl}",
            OrderStatuses.InTransit =>
                $"🚚 *ON THE WAY — {order.OrderCode}*\n" +
                $"━━━━━━━━━━━━━━━━━━\n" +
                $"Hi *{order.CustomerName}*, your *{order.CanCount} × {order.CanSize}* water cans are in transit!{agentLine}{etaLine}\n\n" +
                $"🗺️ *Live Vehicle / Partner GPS:*\n{trackUrl}",
            OrderStatuses.OutForDelivery =>
                $"🏠 *OUT FOR DELIVERY — {order.OrderCode}*\n" +
                $"━━━━━━━━━━━━━━━━━━\n" +
                $"Hi *{order.CustomerName}*, our delivery partner is heading to your doorstep with *{order.CanCount} × {order.CanSize}*!{agentLine}{etaLine}\n\n" +
                $"🗺️ *Watch Live on Map:*\n{trackUrl}",
            OrderStatuses.Delivered =>
                $"🎉 *DELIVERED — {order.OrderCode}*\n" +
                $"━━━━━━━━━━━━━━━━━━\n" +
                $"Hi *{order.CustomerName}*, your *{order.CanCount} × {order.CanSize}* order has been delivered!{emptyLine}{amountLine}{invoiceLine}\n\n" +
                $"Thank you for choosing *Sree Shakthi Waters* 💧\n" +
                $"_Reply *REPEAT* to reorder in 1 tap · *MENU* for options_",
            OrderStatuses.Failed =>
                $"⚠️ *DELIVERY MISSED — {order.OrderCode}*\n" +
                $"━━━━━━━━━━━━━━━━━━\n" +
                $"Hi *{order.CustomerName}*, we couldn't complete delivery today.{(!string.IsNullOrWhiteSpace(order.FailureReason) ? $"\n📝 *Reason:* {order.FailureReason}" : string.Empty)}\n\n" +
                $"_Reply *4* to message support or *MENU* to reschedule._",
            OrderStatuses.Cancelled =>
                $"❌ *ORDER CANCELLED — {order.OrderCode}*\n" +
                $"━━━━━━━━━━━━━━━━━━\n" +
                $"Hi *{order.CustomerName}*, your order (*{order.CanCount} × {order.CanSize}*) has been cancelled.{(!string.IsNullOrWhiteSpace(order.FailureReason) ? $"\n📝 *Note:* {order.FailureReason}" : string.Empty)}\n\n" +
                $"_Reply *1* to book a new Home Order · *MENU* for all options_",
            _ => $"💧 *Order Update — {order.OrderCode}:* {order.Status}",
        };

        await SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = order.WhatsappNumber,
            Body = body,
            MessageType = "status_update",
            OrderCode = order.OrderCode,
        });

        if (order.Status == OrderStatuses.Delivered &&
            !string.IsNullOrWhiteSpace(order.ContactPhone) &&
            order.ContactPhone != order.WhatsappNumber)
        {
            await SendWhatsAppMessageAsync(new SendWhatsAppOptions
            {
                To = order.ContactPhone,
                Body = body,
                MessageType = "status_update",
                OrderCode = order.OrderCode,
            });
        }
    }

    private async Task<(bool Ok, string? ResponseId)> CallWamithraGatewayAsync(
        string gatewayUrl,
        string apiKey,
        SendWhatsAppOptions opts)
    {
        try
        {
            if (!Uri.TryCreate(gatewayUrl.Trim(), UriKind.Absolute, out var targetUri) ||
                (targetUri.Scheme != Uri.UriSchemeHttps && targetUri.Scheme != Uri.UriSchemeHttp))
            {
                _logger.LogWarning("[Wamithra Gateway] Invalid WAM_GATEWAY_URL: {Url}", gatewayUrl);
                return (false, null);
            }

            var phone = GeoHelper.ToWhatsAppPhone(opts.To);
            var message = opts.Body.Length > 4096 ? opts.Body[..4096] : opts.Body;
            var rawBody = JsonSerializer.Serialize(new { phone, message });

            using var req = new HttpRequestMessage(HttpMethod.Post, targetUri)
            {
                Content = new StringContent(rawBody, Encoding.UTF8, "application/json"),
            };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey.Trim());

            var website = GetSetting("WAM_GATEWAY_WEBSITE", "Wamithra:Website");
            if (!string.IsNullOrWhiteSpace(website))
                req.Headers.TryAddWithoutValidation("X-Wam-Website", website.Trim());

            var orgId = GetSetting("WAM_GATEWAY_ORG_ID", "Wamithra:OrgId");
            if (!string.IsNullOrWhiteSpace(orgId))
                req.Headers.TryAddWithoutValidation("X-Wam-Org-Id", orgId.Trim());

            var sessionId = GetSetting("WAM_GATEWAY_SESSION_ID", "Wamithra:SessionId");
            if (!string.IsNullOrWhiteSpace(sessionId))
                req.Headers.TryAddWithoutValidation("X-Wam-Session-Id", sessionId.Trim());

            var useHmac = string.Equals(GetSetting("WAM_GATEWAY_HMAC", "Wamithra:UseHmac"), "true", StringComparison.OrdinalIgnoreCase);
            if (useHmac)
            {
                var ts = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();
                var sigInput = Encoding.UTF8.GetBytes($"{ts}.{rawBody}");
                using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(apiKey.Trim()));
                var sigHex = Convert.ToHexString(hmac.ComputeHash(sigInput)).ToLowerInvariant();
                req.Headers.TryAddWithoutValidation("X-Wam-Timestamp", ts);
                req.Headers.TryAddWithoutValidation("X-Wam-Signature", $"sha256={sigHex}");
            }

            var client = _httpClientFactory.CreateClient("WhatsAppGateway");
            using var res = await client.SendAsync(req);
            var raw = (await res.Content.ReadAsStringAsync()).Trim();

            if (res.IsSuccessStatusCode)
            {
                var id = raw.Length > 120 ? raw[..120] : raw;
                return (true, string.IsNullOrEmpty(id) ? null : id);
            }

            _logger.LogWarning("[Wamithra Gateway] Failed: {Status} {Body}", res.StatusCode, raw);
            return (false, null);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "[Wamithra Gateway] Network error");
            return (false, null);
        }
    }

    private string? GetSetting(string envName, string configKey)
    {
        var env = Environment.GetEnvironmentVariable(envName);
        if (!string.IsNullOrWhiteSpace(env))
            return env.Trim();

        var cfg = _config[configKey];
        return !string.IsNullOrWhiteSpace(cfg) ? cfg.Trim() : null;
    }
}
