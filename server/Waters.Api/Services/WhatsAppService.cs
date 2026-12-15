using System.Web;
using Waters.Api.Data;
using Waters.Api.Models;

namespace Waters.Api.Services;

public sealed class SendWhatsAppOptions
{
    public string To { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public string MessageType { get; set; } = "chat";
    public string? OrderCode { get; set; }
    public string? TemplateName { get; set; }
    public string[]? TemplateParams { get; set; }
    public bool IsAuthOtp { get; set; }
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
    Task<(long Id, bool DeliveredLive)> SendDeliveryOtpWhatsAppAsync(string phone, string otp);
    Task<long> LogInboundWhatsAppMessageAsync(string from, string body);
    Task SendOrderStatusNotificationAsync(OrderNotificationContext order);
}

public sealed class WhatsAppService : IWhatsAppService
{
    private const string DefaultBaseUrl = "http://bhashsms.com/api/sendmsg.php";
    private const string DefaultUser = "MARVEL_ENERGY";
    private const string DefaultSender = "BUZWAP";

    private static readonly IReadOnlyDictionary<string, string> StatusTemplateEnvKeys =
        new Dictionary<string, string>(StringComparer.Ordinal)
        {
            [OrderStatuses.OrderMade] = "BHASHSMS_ORDER_CONFIRMED_TEMPLATE",
            [OrderStatuses.Picked] = "BHASHSMS_ORDER_PICKED_TEMPLATE",
            [OrderStatuses.InTransit] = "BHASHSMS_ORDER_TRANSIT_TEMPLATE",
            [OrderStatuses.OutForDelivery] = "BHASHSMS_ORDER_OUT_TEMPLATE",
            [OrderStatuses.Delivered] = "BHASHSMS_ORDER_DELIVERED_TEMPLATE",
            [OrderStatuses.Cancelled] = "BHASHSMS_ORDER_CANCELLED_TEMPLATE",
        };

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
        var bhashRes = await CallBhashSmsApiAsync(opts);

        var id = await _repo.InsertWhatsAppMessageAsync(new WhatsAppMessageRecord
        {
            WhatsappNumber = opts.To,
            Direction = "outbound",
            Body = opts.Body,
            MessageType = opts.MessageType,
            OrderCode = opts.OrderCode,
            MetaMessageId = bhashRes.ResponseId,
        });

        await _realtime.NotifyWhatsAppMessageAsync(opts.To, "outbound", opts.MessageType, opts.OrderCode);

        return (id, bhashRes.Ok);
    }

    public Task<(long Id, bool DeliveredLive)> SendDeliveryOtpWhatsAppAsync(string phone, string otp)
    {
        var otpTemplate = GetSetting("BHASHSMS_OTP_TEMPLATE", "BhashSms:OtpTemplate");
        return SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = phone,
            Body = $"Waters Delivery Login OTP: {otp}\nValid for 5 minutes. Do not share this code.",
            MessageType = "otp",
            TemplateName = string.IsNullOrEmpty(otpTemplate) ? null : otpTemplate,
            TemplateParams = new[] { otp },
            IsAuthOtp = !string.IsNullOrEmpty(otpTemplate),
        });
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
        var agentLine = !string.IsNullOrWhiteSpace(order.AgentName)
            ? $"\nDelivery Partner: {order.AgentName}{(!string.IsNullOrWhiteSpace(order.AgentPhone) ? $" ({order.AgentPhone})" : string.Empty)}"
            : string.Empty;
        var etaLine = !string.IsNullOrWhiteSpace(order.EtaTime)
            ? $"\nEstimated Arrival (ETA): {order.EtaTime}"
            : string.Empty;
        var amountLine = order.TotalAmount is > 0
            ? $"\nTotal: ₹{order.TotalAmount} ({(order.PaymentMode ?? "cod").ToUpperInvariant()})"
            : string.Empty;
        var invoiceLine = !string.IsNullOrWhiteSpace(order.InvoiceNumber)
            ? $"\nInvoice: {order.InvoiceNumber}"
            : string.Empty;
        var emptyLine = order.EmptyCansReturned is > 0
            ? $"\nEmpty Cans Returned: {order.EmptyCansReturned}"
            : string.Empty;

        var body = order.Status switch
        {
            OrderStatuses.OrderMade =>
                $"Waters — Order Confirmed ({order.OrderCode})\n" +
                $"Hi {order.CustomerName}, your order for {order.CanCount} × {order.CanSize} is confirmed.{amountLine}\n" +
                $"Slot: {order.PreferredDate} ({order.PreferredTime}).\n" +
                $"We will notify you right here in WhatsApp as it moves.",
            OrderStatuses.Picked =>
                $"Order Picked Up — {order.OrderCode}\n" +
                $"Hi {order.CustomerName}, your {order.CanCount} × {order.CanSize} order has been loaded at Waters hub.{agentLine}",
            OrderStatuses.InTransit =>
                $"Order In Transit — {order.OrderCode}\n" +
                $"Hi {order.CustomerName}, your water cans ({order.CanCount} × {order.CanSize}) are on the way to your area.{agentLine}{etaLine}",
            OrderStatuses.OutForDelivery =>
                $"Out for Delivery — {order.OrderCode}\n" +
                $"Hi {order.CustomerName}, your delivery partner is heading to your doorstep with {order.CanCount} × {order.CanSize}!{agentLine}{etaLine}",
            OrderStatuses.Delivered =>
                $"Delivered & Invoice — {order.OrderCode}\n" +
                $"Hi {order.CustomerName}, your {order.CanCount} × {order.CanSize} water cans have been delivered.{emptyLine}{amountLine}{invoiceLine}\n" +
                $"Thank you for choosing Waters! Reply \"Repeat\" anytime to reorder in 1 tap.",
            OrderStatuses.Failed =>
                $"Delivery Attempt Missed — {order.OrderCode}\n" +
                $"Hi {order.CustomerName}, we could not complete delivery today.{(!string.IsNullOrWhiteSpace(order.FailureReason) ? $"\nReason: {order.FailureReason}" : string.Empty)}\n" +
                $"Reply \"Menu\" or \"4\" to reschedule your slot.",
            OrderStatuses.Cancelled =>
                $"Order Cancelled — {order.OrderCode}\n" +
                $"Hi {order.CustomerName}, your order ({order.CanCount} × {order.CanSize}) has been cancelled.{(!string.IsNullOrWhiteSpace(order.FailureReason) ? $"\nNote: {order.FailureReason}" : string.Empty)}\n" +
                $"Reply \"Menu\" anytime to place a new Home or Commercial order.",
            _ => $"Order Update — {order.OrderCode}: {order.Status}",
        };

        string? templateName = null;
        if (StatusTemplateEnvKeys.TryGetValue(order.Status, out var envKey))
        {
            var val = Environment.GetEnvironmentVariable(envKey)?.Trim();
            if (!string.IsNullOrEmpty(val))
                templateName = val;
        }

        var templateParams = new[]
        {
            order.CustomerName,
            order.OrderCode,
            $"{order.CanCount} x {order.CanSize}",
            !string.IsNullOrWhiteSpace(order.EtaTime) ? order.EtaTime : $"{order.PreferredDate} {order.PreferredTime}",
        };

        await SendWhatsAppMessageAsync(new SendWhatsAppOptions
        {
            To = order.WhatsappNumber,
            Body = body,
            MessageType = "status_update",
            OrderCode = order.OrderCode,
            TemplateName = templateName,
            TemplateParams = templateParams,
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
                TemplateName = templateName,
                TemplateParams = templateParams,
            });
        }
    }

    public static string? BuildBhashSmsRequestUrl(
        string baseUrl,
        string user,
        string pass,
        string sender,
        SendWhatsAppOptions opts)
    {
        if (string.IsNullOrWhiteSpace(user) || string.IsNullOrWhiteSpace(pass) || string.IsNullOrWhiteSpace(sender))
            return null;

        var qs = HttpUtility.ParseQueryString(string.Empty);
        qs["user"] = user;
        qs["pass"] = pass;
        qs["sender"] = sender;
        qs["phone"] = GeoHelper.ToBhashSmsPhone(opts.To);
        qs["priority"] = "wa";

        if (opts.IsAuthOtp && !string.IsNullOrWhiteSpace(opts.TemplateName))
        {
            qs["text"] = opts.TemplateName;
            qs["stype"] = "auth";
            if (opts.TemplateParams is { Length: > 0 })
                qs["Params"] = string.Join(",", opts.TemplateParams);
        }
        else if (!string.IsNullOrWhiteSpace(opts.TemplateName))
        {
            qs["text"] = opts.TemplateName;
            qs["stype"] = "normal";
            if (opts.TemplateParams is { Length: > 0 })
                qs["Params"] = string.Join(",", opts.TemplateParams);
        }
        else
        {
            qs["text"] = opts.Body;
            qs["stype"] = "normal";
            qs["htype"] = "normal";
        }

        return $"{baseUrl}?{qs}";
    }

    private async Task<(bool Ok, string? ResponseId)> CallBhashSmsApiAsync(SendWhatsAppOptions opts)
    {
        var baseUrl = GetSetting("BHASHSMS_BASE_URL", "BhashSms:BaseUrl") ?? DefaultBaseUrl;
        var user = GetSetting("BHASHSMS_USER", "BhashSms:User") ?? DefaultUser;
        var pass = GetSetting("BHASHSMS_PASS", "BhashSms:Pass") ?? string.Empty;
        var sender = GetSetting("BHASHSMS_SENDER", "BhashSms:Sender") ?? DefaultSender;

        var requestUrl = BuildBhashSmsRequestUrl(baseUrl, user, pass, sender, opts);
        if (requestUrl is null)
            return (false, null);

        try
        {
            var client = _httpClientFactory.CreateClient("BhashSms");
            using var res = await client.GetAsync(requestUrl);
            var raw = (await res.Content.ReadAsStringAsync()).Trim();
            if (res.IsSuccessStatusCode &&
                !raw.Contains("error", StringComparison.OrdinalIgnoreCase) &&
                !raw.Contains("invalid", StringComparison.OrdinalIgnoreCase))
            {
                var id = raw.Length > 120 ? raw[..120] : raw;
                return (true, string.IsNullOrEmpty(id) ? null : id);
            }

            _logger.LogWarning("[BhashSMS API] Failed: {Status} {Body}", res.StatusCode, raw);
            return (false, null);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "[BhashSMS API] Network error");
            return (false, null);
        }
    }

    private string? GetSetting(string envName, string configKey)
    {
        var env = Environment.GetEnvironmentVariable(envName)?.Trim();
        if (!string.IsNullOrEmpty(env))
            return env;
        var cfg = _config[configKey]?.Trim();
        return string.IsNullOrEmpty(cfg) ? null : cfg;
    }
}
