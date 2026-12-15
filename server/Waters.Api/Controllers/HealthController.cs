using Microsoft.AspNetCore.Mvc;

namespace Waters.Api.Controllers;

[ApiController]
[Route("api/health")]
public sealed class HealthController : ControllerBase
{
    [HttpGet]
    public IActionResult Get()
    {
        return Ok(new
        {
            ok = true,
            service = "Waters Automation API",
            timestamp = DateTimeOffset.UtcNow.ToString("O"),
        });
    }
}
