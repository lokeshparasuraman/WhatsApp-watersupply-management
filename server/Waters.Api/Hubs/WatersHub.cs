using Microsoft.AspNetCore.SignalR;

namespace Waters.Api.Hubs;

public sealed class WatersHub : Hub
{
    public const string HubRoute = "/hubs/waters";
    public const string DashboardGroup = "dashboard";

    public override async Task OnConnectedAsync()
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, DashboardGroup);
        await base.OnConnectedAsync();
    }

    public async Task JoinAgentChannel(long agentId)
    {
        if (agentId > 0)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"agent:{agentId}");
        }
    }

    public async Task JoinConversationChannel(string phone)
    {
        if (!string.IsNullOrWhiteSpace(phone))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"wa:{phone.Trim()}");
        }
    }

    public async Task LeaveConversationChannel(string phone)
    {
        if (!string.IsNullOrWhiteSpace(phone))
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"wa:{phone.Trim()}");
        }
    }

    public async Task JoinTrackChannel(string orderCode)
    {
        if (!string.IsNullOrWhiteSpace(orderCode))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"track:{orderCode.Trim().ToUpperInvariant()}");
        }
    }

    public async Task LeaveTrackChannel(string orderCode)
    {
        if (!string.IsNullOrWhiteSpace(orderCode))
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"track:{orderCode.Trim().ToUpperInvariant()}");
        }
    }
}
