using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Waters.Api.Data;

namespace Waters.Tests;

public sealed class WatersApiFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IWatersRepository>();
            services.AddSingleton<IWatersRepository, InMemoryWatersRepository>();
        });
    }
}

public sealed class WatersApiIntegrationTests
{
    [Fact]
    public async Task HealthEndpoint_ReturnsWatersServiceName()
    {
        using var factory = new WatersApiFactory();
        var client = factory.CreateClient();

        var res = await client.GetAsync("/api/health");
        res.EnsureSuccessStatusCode();
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(json.GetProperty("ok").GetBoolean());
        Assert.Equal("Waters Automation API", json.GetProperty("service").GetString());
    }

    [Fact]
    public async Task OrdersLifecycle_CreateAssignStatusCancelDelete_WorksEndToEnd()
    {
        using var factory = new WatersApiFactory();
        var client = factory.CreateClient();

        // Create
        var createRes = await client.PostAsJsonAsync("/api/orders", new
        {
            order_type = "home",
            customer_name = "Test Customer",
            whatsapp_number = "+919988776655",
            can_size = "20L Can",
            can_count = 3,
            address = "10 Main St",
            area_name = "Indiranagar",
            pincode = "560038",
            preferred_date = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd"),
            preferred_time = "09:00 AM - 11:00 AM",
            payment_mode = "upi",
        });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<JsonElement>();
        var id = created.GetProperty("id").GetInt64();
        Assert.StartsWith("WT-", created.GetProperty("invoice_number").GetString());
        Assert.Equal(135, created.GetProperty("total_amount").GetDouble());

        // Assign
        var assignRes = await client.PostAsJsonAsync($"/api/orders/{id}/assign", new { method = "pincode" });
        assignRes.EnsureSuccessStatusCode();
        var assigned = await assignRes.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, assigned.GetProperty("agentId").GetInt64());

        // Update Status -> delivered
        var statusRes = await client.PatchAsJsonAsync($"/api/orders/{id}/status", new
        {
            status = "delivered",
            emptyCansReturned = 2,
            cashCollected = 0,
        });
        statusRes.EnsureSuccessStatusCode();

        // Delivered order cannot be cancelled
        var cancelDeliveredRes = await client.PostAsJsonAsync($"/api/orders/{id}/cancel", new { reason = "test" });
        Assert.Equal(HttpStatusCode.BadRequest, cancelDeliveredRes.StatusCode);

        // Stats & Revenue
        var statsRes = await client.GetFromJsonAsync<JsonElement>("/api/orders/stats");
        Assert.True(statsRes.GetProperty("total").GetInt64() >= 5);

        var revRes = await client.GetFromJsonAsync<JsonElement>("/api/orders/revenue?period=day");
        Assert.Equal("day", revRes.GetProperty("period").GetString());

        // Delete
        var delRes = await client.DeleteAsync($"/api/orders/{id}");
        delRes.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task WhatsAppChatbot_MenuAndOrderFlow_UsesWatersBranding()
    {
        using var factory = new WatersApiFactory();
        var client = factory.CreateClient();
        var phone = "+919111222333";

        var hi = await client.PostAsJsonAsync("/api/whatsapp/simulate", new { from = phone, text = "Hi" });
        hi.EnsureSuccessStatusCode();
        var hiJson = await hi.Content.ReadFromJsonAsync<JsonElement>();
        var menuReply = hiJson.GetProperty("reply").GetString()!;
        Assert.Contains("Welcome to WATERS", menuReply);
        Assert.DoesNotContain("SHAKTHI", menuReply, StringComparison.OrdinalIgnoreCase);

        // Step through Home Order flow
        var steps = new[]
        {
            ("1", "ASK_NAME"),
            ("Kiran", "ASK_CONTACT_PHONE"),
            ("same", "ASK_CAN_SIZE"),
            ("1", "ASK_CAN_COUNT"),
            ("2", "ASK_ADDRESS"),
            ("12 Cross", "ASK_AREA"),
            ("Indiranagar", "ASK_PINCODE"),
            ("560038", "ASK_LANDMARK"),
            ("Near Metro", "ASK_DATE"),
            ("today", "ASK_TIME"),
            ("2", "ASK_PAYMENT"),
            ("1", "AWAIT_MENU"),
        };

        JsonElement lastJson = default;
        foreach (var (input, expectedState) in steps)
        {
            var r = await client.PostAsJsonAsync("/api/whatsapp/simulate", new { from = phone, text = input });
            r.EnsureSuccessStatusCode();
            lastJson = await r.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(expectedState, lastJson.GetProperty("state").GetString());
        }

        Assert.StartsWith("AQ-", lastJson.GetProperty("createdOrderCode").GetString());

        // Verify outbound messages contain Waters and never Shakthi or AquaFlow
        var msgsRes = await client.GetFromJsonAsync<JsonElement>($"/api/whatsapp/messages?phone={Uri.EscapeDataString(phone)}");
        var allBodies = string.Join("\n", msgsRes.GetProperty("messages").EnumerateArray().Select(m => m.GetProperty("body").GetString()));
        Assert.Contains("Waters", allBodies);
        Assert.DoesNotContain("Shakthi", allBodies, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("AquaFlow", allBodies, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task AgentOtpAuth_And_BusinessEndpoints_WorkEndToEnd()
    {
        using var factory = new WatersApiFactory();
        var client = factory.CreateClient();

        // Request OTP
        var otpRes = await client.PostAsJsonAsync("/api/agents/auth/request-otp", new { phone = "9845011101" });
        otpRes.EnsureSuccessStatusCode();
        var otpJson = await otpRes.Content.ReadFromJsonAsync<JsonElement>();
        var devOtp = otpJson.GetProperty("devOtp").GetString();
        Assert.Equal(6, devOtp?.Length);

        // Verify OTP
        var verifyRes = await client.PostAsJsonAsync("/api/agents/auth/verify-otp", new { phone = "+919845011101", otp = devOtp });
        verifyRes.EnsureSuccessStatusCode();
        var verifyJson = await verifyRes.Content.ReadFromJsonAsync<JsonElement>();
        var token = verifyJson.GetProperty("token").GetString()!;

        // /auth/me
        var meReq = new HttpRequestMessage(HttpMethod.Get, "/api/agents/auth/me");
        meReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var meRes = await client.SendAsync(meReq);
        meRes.EnsureSuccessStatusCode();

        // Alerts reply
        var replyRes = await client.PostAsJsonAsync("/api/alerts/1/reply", new { reply = "Sent with driver!" });
        replyRes.EnsureSuccessStatusCode();

        // Clusters, Routes, Forecast, Customers, Subscriptions, Leads, Reconciliation
        var clustersRes = await client.GetFromJsonAsync<JsonElement>("/api/orders/clusters?mode=distance&radiusKm=3");
        Assert.True(clustersRes.GetProperty("clusters").GetArrayLength() >= 1);

        var routesRes = await client.PostAsJsonAsync("/api/routes/optimize", new { date = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd"), notifyWhatsApp = true });
        routesRes.EnsureSuccessStatusCode();

        var forecastRes = await client.GetFromJsonAsync<JsonElement>("/api/intelligence/forecast");
        Assert.True(forecastRes.GetProperty("areaForecast").GetArrayLength() >= 1);

        var subRunRes = await client.PostAsync("/api/subscriptions/run-due", null);
        subRunRes.EnsureSuccessStatusCode();
        var subJson = await subRunRes.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, subJson.GetProperty("createdOrders").GetInt32());

        var inviteRes = await client.PostAsync("/api/leads/1/invite", null);
        inviteRes.EnsureSuccessStatusCode();

        var reconRes = await client.GetFromJsonAsync<JsonElement>("/api/finance/reconciliation");
        Assert.True(reconRes.GetProperty("summary").GetProperty("upiCollected").GetDouble() > 0);
    }
}
