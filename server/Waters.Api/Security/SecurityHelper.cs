using System.Security.Cryptography;
using System.Text;

namespace Waters.Api.Security;

public static class SecurityHelper
{
    private static readonly Lazy<byte[]> EphemeralOtpKey = new(() => RandomNumberGenerator.GetBytes(32));

    public static string HashSessionToken(string rawToken)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    public static string HashOtp(string phone, string otpCode)
    {
        var configuredSecret = Environment.GetEnvironmentVariable("OTP_HMAC_SECRET")?.Trim()
            ?? Environment.GetEnvironmentVariable("APP_SECRET")?.Trim();

        var key = !string.IsNullOrEmpty(configuredSecret)
            ? Encoding.UTF8.GetBytes(configuredSecret)
            : EphemeralOtpKey.Value;

        var payload = Encoding.UTF8.GetBytes($"{phone}:{otpCode}");
        using var hmac = new HMACSHA256(key);
        return Convert.ToHexString(hmac.ComputeHash(payload)).ToLowerInvariant();
    }

    public static bool VerifyOtp(string phone, string providedOtp, string storedHash)
    {
        var candidateHash = HashOtp(phone, providedOtp);
        return FixedTimeEquals(candidateHash, storedHash);
    }

    public static bool FixedTimeEquals(string left, string right)
    {
        var leftBytes = Encoding.UTF8.GetBytes(left);
        var rightBytes = Encoding.UTF8.GetBytes(right);
        if (leftBytes.Length != rightBytes.Length)
            return false;
        return CryptographicOperations.FixedTimeEquals(leftBytes, rightBytes);
    }

    public static string GenerateSecureToken(int byteLength = 32)
    {
        return Convert.ToHexString(RandomNumberGenerator.GetBytes(byteLength)).ToLowerInvariant();
    }

    public static string GenerateNumericOtp(int digits = 6)
    {
        var min = (int)Math.Pow(10, digits - 1);
        var max = (int)Math.Pow(10, digits);
        return RandomNumberGenerator.GetInt32(min, max).ToString();
    }
}
