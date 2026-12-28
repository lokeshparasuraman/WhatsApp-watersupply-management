using System.Security.Cryptography;
using System.Text;

namespace Waters.Api.Security;

public static class SecurityHelper
{
    private const int Pbkdf2Iterations = 120_000;
    private const int SaltSize = 16;
    private const int HashSize = 32;
    private const int NonceSize = 12;
    private const int TagSize = 16;

    private static readonly Lazy<byte[]> EphemeralKey = new(() => RandomNumberGenerator.GetBytes(32));

    private static byte[] ResolveMasterKeyBytes()
    {
        var configuredSecret =
            Environment.GetEnvironmentVariable("ADMIN_ENCRYPTION_KEY")?.Trim()
            ?? Environment.GetEnvironmentVariable("OTP_HMAC_SECRET")?.Trim()
            ?? Environment.GetEnvironmentVariable("APP_SECRET")?.Trim();

        if (!string.IsNullOrEmpty(configuredSecret))
        {
            // Derive a fixed 256-bit key from the configured secret
            return SHA256.HashData(Encoding.UTF8.GetBytes(configuredSecret));
        }

        return EphemeralKey.Value;
    }

    public static string HashSessionToken(string rawToken)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    /// <summary>
    /// Hashes a password with PBKDF2-SHA512 using a random 128-bit salt and 120,000 iterations.
    /// Format: pbkdf2-sha512$&lt;iterations&gt;$&lt;salt_b64&gt;$&lt;hash_b64&gt;
    /// </summary>
    public static string HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var hash = Rfc2898DeriveBytes.Pbkdf2(
            Encoding.UTF8.GetBytes(password),
            salt,
            Pbkdf2Iterations,
            HashAlgorithmName.SHA512,
            HashSize);

        return $"pbkdf2-sha512${Pbkdf2Iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
    }

    /// <summary>
    /// Verifies a password against a stored PBKDF2-SHA512 hash in constant time.
    /// </summary>
    public static bool VerifyPassword(string password, string storedHash)
    {
        if (string.IsNullOrWhiteSpace(password) || string.IsNullOrWhiteSpace(storedHash))
            return false;

        var parts = storedHash.Split('$');
        if (parts.Length != 4 || parts[0] != "pbkdf2-sha512")
            return false;

        if (!int.TryParse(parts[1], out var iterations) || iterations < 10_000)
            return false;

        byte[] salt;
        byte[] expectedHash;
        try
        {
            salt = Convert.FromBase64String(parts[2]);
            expectedHash = Convert.FromBase64String(parts[3]);
        }
        catch (FormatException)
        {
            return false;
        }

        var actualHash = Rfc2898DeriveBytes.Pbkdf2(
            Encoding.UTF8.GetBytes(password),
            salt,
            iterations,
            HashAlgorithmName.SHA512,
            expectedHash.Length);

        return CryptographicOperations.FixedTimeEquals(actualHash, expectedHash);
    }

    /// <summary>
    /// Deterministic blind index for encrypted username lookups (lowercased &amp; trimmed).
    /// </summary>
    public static string HashUsername(string username)
    {
        var normalized = username.Trim().ToLowerInvariant();
        var key = ResolveMasterKeyBytes();
        using var hmac = new HMACSHA256(key);
        return Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes($"admin-user:{normalized}"))).ToLowerInvariant();
    }

    /// <summary>
    /// Encrypts sensitive text at rest using AES-256-GCM (authenticated encryption).
    /// Format: enc-v1$&lt;nonce_b64&gt;$&lt;tag_b64&gt;$&lt;cipher_b64&gt;
    /// </summary>
    public static string EncryptField(string plaintext)
    {
        var key = ResolveMasterKeyBytes();
        var nonce = RandomNumberGenerator.GetBytes(NonceSize);
        var plainBytes = Encoding.UTF8.GetBytes(plaintext);
        var cipherBytes = new byte[plainBytes.Length];
        var tag = new byte[TagSize];

        using var aes = new AesGcm(key, TagSize);
        aes.Encrypt(nonce, plainBytes, cipherBytes, tag);

        return $"enc-v1${Convert.ToBase64String(nonce)}${Convert.ToBase64String(tag)}${Convert.ToBase64String(cipherBytes)}";
    }

    /// <summary>
    /// Decrypts a field encrypted with <see cref="EncryptField"/>.
    /// </summary>
    public static string? DecryptField(string encrypted)
    {
        if (string.IsNullOrWhiteSpace(encrypted))
            return null;

        var parts = encrypted.Split('$');
        if (parts.Length != 4 || parts[0] != "enc-v1")
            return null;

        try
        {
            var key = ResolveMasterKeyBytes();
            var nonce = Convert.FromBase64String(parts[1]);
            var tag = Convert.FromBase64String(parts[2]);
            var cipherBytes = Convert.FromBase64String(parts[3]);
            var plainBytes = new byte[cipherBytes.Length];

            using var aes = new AesGcm(key, TagSize);
            aes.Decrypt(nonce, cipherBytes, tag, plainBytes);
            return Encoding.UTF8.GetString(plainBytes);
        }
        catch
        {
            return null;
        }
    }

    public static string HashOtp(string phone, string otpCode)
    {
        var configuredSecret = Environment.GetEnvironmentVariable("OTP_HMAC_SECRET")?.Trim()
            ?? Environment.GetEnvironmentVariable("APP_SECRET")?.Trim();

        var key = !string.IsNullOrEmpty(configuredSecret)
            ? Encoding.UTF8.GetBytes(configuredSecret)
            : EphemeralKey.Value;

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
