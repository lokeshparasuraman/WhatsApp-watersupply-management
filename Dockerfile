# =============================================================================
# Multi-Stage Linux Production Dockerfile — Waters Platform (.NET 8 + React 19)
# Serves Landing Page (/), Owner Console (/admin), Delivery (/delivery) & APIs
# =============================================================================

# Stage 1: Build Vite + React 19 SPA
FROM node:20-alpine AS web-build
WORKDIR /src/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

# Stage 2: Build & Publish ASP.NET Core 8 Server
FROM mcr.microsoft.com/dotnet/sdk:8.0-bookworm-slim AS api-build
WORKDIR /src
COPY server/Waters.Api/Waters.Api.csproj server/Waters.Api/
RUN dotnet restore server/Waters.Api/Waters.Api.csproj
COPY server/ server/
RUN dotnet publish server/Waters.Api/Waters.Api.csproj \
    --configuration Release \
    --no-restore \
    --output /app/publish \
    /p:UseAppHost=false

# Bundle compiled SPA directly into ASP.NET Core wwwroot
COPY --from=web-build /src/client/dist /app/publish/wwwroot

# Stage 3: Minimal Hardened Linux Runtime
FROM mcr.microsoft.com/dotnet/aspnet:8.0-bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 waters \
    && useradd --uid 10001 --gid waters --shell /sbin/nologin --create-home waters

COPY --from=api-build --chown=waters:waters /app/publish ./

ENV ASPNETCORE_ENVIRONMENT=Production \
    HOST=0.0.0.0 \
    PORT=4000 \
    DOTNET_EnableDiagnostics=0 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1

USER waters
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:${PORT:-4000}/api/health || exit 1

ENTRYPOINT ["dotnet", "Waters.Api.dll"]
