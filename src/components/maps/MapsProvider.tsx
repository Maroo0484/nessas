import React, { createContext, useContext } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

const MapsAvailabilityContext = createContext<boolean>(false);

export function useMapsAvailable(): boolean {
  return useContext(MapsAvailabilityContext);
}

export function MapsProvider({ children }: { children: React.ReactNode }) {
  const hasKey = MAPS_API_KEY.trim().length > 0;

  if (!hasKey) {
    return (
      <MapsAvailabilityContext.Provider value={false}>
        {children}
      </MapsAvailabilityContext.Provider>
    );
  }

  return (
    <MapsAvailabilityContext.Provider value={true}>
      <APIProvider
        apiKey={MAPS_API_KEY}
        language="ko"
        region="KR"
        libraries={['places', 'marker']}
      >
        {children}
      </APIProvider>
    </MapsAvailabilityContext.Provider>
  );
}
