import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.lennartkeller.robocoach",
  appName: "robocoach",
  webDir: "build",
  plugins:{
      CapacitorHttp: {
          enabled: true,
          },
      },
};

export default config;
