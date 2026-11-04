'use client';

import { useEffect, useState } from 'react';
import { Provider as RollbarProvider } from '@rollbar/react';
import { fetchRollbarClientToken } from '../core/runtime-config/runtime-config';

interface RuntimeRollbarProviderProps {
  children: React.ReactNode;
}

export default function RuntimeRollbarProvider({ children }: RuntimeRollbarProviderProps) {
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    fetchRollbarClientToken().then(setToken);
  }, []);

  if (!token) {
    return <>{children}</>;
  }

  return (
    <RollbarProvider
      config={{
        accessToken: token,
        captureUncaught: true,
        captureUnhandledRejections: true,
        environment: process.env.NODE_ENV,
        scrubFields: ['token', 'jwt_token', 'accessToken', 'refresh_token', 'authorization', 'vin', 'link_token'],
        scrubTelemetryInputs: true,
        scrubRequestBody: true,
      }}
    >
      {children}
    </RollbarProvider>
  );
}