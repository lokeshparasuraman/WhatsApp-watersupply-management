using System.Text.RegularExpressions;

namespace Waters.Api.Data;

public sealed record GeoLocation(string Area, string Pincode, double Lat, double Lng);

public static partial class GeoHelper
{
    public static readonly IReadOnlyList<GeoLocation> ServiceLocations = new[]
    {
        new GeoLocation("Indiranagar", "560038", 12.9784, 77.6408),
        new GeoLocation("Koramangala", "560034", 12.9352, 77.6245),
        new GeoLocation("Whitefield", "560066", 12.9698, 77.7500),
        new GeoLocation("Jayanagar", "560041", 12.9299, 77.5824),
        new GeoLocation("HSR Layout", "560102", 12.9121, 77.6446),
        new GeoLocation("Malleshwaram", "560003", 13.0031, 77.5643),
        new GeoLocation("BTM Layout", "560076", 12.9166, 77.6101),
        new GeoLocation("Marathahalli", "560037", 12.9591, 77.6974),
        new GeoLocation("JP Nagar", "560078", 12.9063, 77.5857),
        new GeoLocation("Hebbal", "560024", 13.0358, 77.5970),
    };

    public static (double Lat, double Lng) ResolveCoordinates(string areaName, string pincode)
    {
        var cleanPin = (pincode ?? string.Empty).Trim();
        var cleanArea = (areaName ?? string.Empty).Trim().ToLowerInvariant();

        var byPin = ServiceLocations.FirstOrDefault(l => l.Pincode == cleanPin);
        if (byPin is not null)
            return (byPin.Lat, byPin.Lng);

        if (!string.IsNullOrEmpty(cleanArea))
        {
            var byArea = ServiceLocations.FirstOrDefault(l =>
            {
                var lower = l.Area.ToLowerInvariant();
                return lower == cleanArea || lower.Contains(cleanArea) || cleanArea.Contains(lower);
            });
            if (byArea is not null)
                return (byArea.Lat, byArea.Lng);
        }

        var digits = NonDigitsRegex().Replace(cleanPin, string.Empty);
        var tail = digits.Length > 3 ? digits[^3..] : (digits.Length > 0 ? digits : "500");
        if (!int.TryParse(tail, out var seed))
            seed = 500;

        var latOffset = ((seed % 40) - 20) * 0.004;
        var lngOffset = (((seed * 7) % 40) - 20) * 0.004;

        return (
            Math.Round(12.9716 + latOffset, 5),
            Math.Round(77.5946 + lngOffset, 5)
        );
    }

    public static double HaversineDistanceKm(double lat1, double lng1, double lat2, double lng2)
    {
        const double EarthRadiusKm = 6371.0;
        static double ToRad(double deg) => deg * Math.PI / 180.0;

        var dLat = ToRad(lat2 - lat1);
        var dLng = ToRad(lng2 - lng1);
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(ToRad(lat1)) * Math.Cos(ToRad(lat2)) *
                Math.Sin(dLng / 2) * Math.Sin(dLng / 2);
        var c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
        return Math.Round(EarthRadiusKm * c, 2);
    }

    public static bool TryNormalizeTenDigitPhone(string? input, out string normalized)
    {
        var digits = NonDigitsRegex().Replace((input ?? string.Empty).Trim(), string.Empty);
        if (digits.Length == 12 && digits.StartsWith("91", StringComparison.Ordinal))
            digits = digits[2..];

        if (digits.Length != 10)
        {
            normalized = string.Empty;
            return false;
        }

        normalized = $"+91{digits}";
        return true;
    }

    public static string NormalizeIndianPhone(string input)
    {
        return TryNormalizeTenDigitPhone(input, out var normalized)
            ? normalized
            : (input ?? string.Empty).Trim();
    }

    public static string ToWhatsAppPhone(string phone)
    {
        var digits = NonDigitsRegex().Replace(phone ?? string.Empty, string.Empty);
        if (digits.Length == 10) return $"91{digits}";
        if (digits.Length > 12) return $"91{digits[^10..]}";
        return digits;
    }

    public static string ExtractDigits(string input) =>
        NonDigitsRegex().Replace(input ?? string.Empty, string.Empty);

    [GeneratedRegex(@"\D")]
    private static partial Regex NonDigitsRegex();
}
