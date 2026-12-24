namespace Waters.Api.Data;

public static class PricingHelper
{
    public static readonly IReadOnlyDictionary<string, double> CanPrices = new Dictionary<string, double>(StringComparer.Ordinal)
    {
        ["20L Can"] = 45,
        ["10L Can"] = 30,
        ["5L Jar"] = 25,
        ["2L Case (9)"] = 165,
        ["1L Case (12)"] = 120,
        ["500ml Case (24)"] = 135,
        ["300ml Case (24)"] = 115,
    };

    public static double GetCanUnitPrice(string canSize) =>
        CanPrices.TryGetValue(canSize, out var price) ? price : 45;

    public static string GenerateInvoiceNumber(string orderCode)
    {
        var ym = DateTime.UtcNow.ToString("yyyyMM");
        var suffix = orderCode.Replace("AQ-", string.Empty, StringComparison.OrdinalIgnoreCase);
        return $"WT-{ym}-{suffix}";
    }
}
