const path = require('path');
const os = require('os');

const home = os.homedir();
const appDir = path.join(home, 'waters-app');
const dotnetBin = path.join(home, '.dotnet');

module.exports = {
  apps: [
    {
      name: 'waters-server',
      cwd: appDir,
      script: path.join(dotnetBin, 'dotnet'),
      args: 'Waters.Api.dll',
      interpreter: 'none',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      env: {
        ASPNETCORE_ENVIRONMENT: 'Production',
        HOST: '0.0.0.0',
        PORT: '5000',
        DOTNET_ROOT: dotnetBin,
        DOTNET_EnableDiagnostics: '0',
        DOTNET_CLI_TELEMETRY_OPTOUT: '1',
        PATH: `${dotnetBin}:${path.join(dotnetBin, 'tools')}:${process.env.PATH}`,
      },
    },
    {
      name: 'waters-client',
      cwd: __dirname,
      script: 'bash',
      args: 'deploy/linux/user-deploy.sh client-monitor',
      interpreter: 'none',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      env: {
        APP_DIR: appDir,
      },
    },
    {
      name: 'waters-watchdog',
      cwd: __dirname,
      script: 'bash',
      args: 'deploy/linux/user-deploy.sh watch',
      interpreter: 'none',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      env: {
        PORT: '5000',
        APP_DIR: appDir,
        DOTNET_ROOT: dotnetBin,
        PATH: `${dotnetBin}:${path.join(dotnetBin, 'tools')}:${process.env.PATH}`,
      },
    },
  ],
};
