interface RuntimeConfig {
  rollbarClientToken?: string;
}

export async function fetchRollbarClientToken(): Promise<string> {
  try {
    const response = await fetch('/api/runtime-config');
    const config: RuntimeConfig = await response.json();

    return config.rollbarClientToken ?? '';
  } catch {
    return '';
  }
}
