import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { RootState } from '../app/store';

export const DEFAULT_VPN_IP = '0.0.0.0';

const PUBLIC_IP_STORAGE_KEY = 'belnet-gui.lastPublicIp';

/**
 * The public IP can only be looked up while NOT connected: once the exit is
 * mapped every lookup returns the exit node's address. Keep the last one we
 * saw so it can still be shown when the GUI starts already connected.
 */
const readLastPublicIp = (): string | undefined => {
  try {
    return window.localStorage.getItem(PUBLIC_IP_STORAGE_KEY) || undefined;
  } catch (e) {
    return undefined;
  }
};

export const persistLastPublicIp = (ip: string): void => {
  try {
    window.localStorage.setItem(PUBLIC_IP_STORAGE_KEY, ip);
  } catch (e) {
    // storage unavailable: only this session keeps the value
  }
};

const DEVICE_LOCATION_STORAGE_KEY = 'belnet-gui.lastDeviceLocation';

export type DeviceLocation = { latitude: number; longitude: number };

/**
 * Approximate device location (from the public IP), used to pick the nearest
 * exit node. Like the public IP it can only be looked up while disconnected,
 * so the last one is kept for when the GUI starts already connected.
 */
const readLastDeviceLocation = (): DeviceLocation | undefined => {
  try {
    const raw = window.localStorage.getItem(DEVICE_LOCATION_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : undefined;
    return parsed &&
      typeof parsed.latitude === 'number' &&
      typeof parsed.longitude === 'number'
      ? { latitude: parsed.latitude, longitude: parsed.longitude }
      : undefined;
  } catch (e) {
    return undefined;
  }
};

export const persistLastDeviceLocation = (location: DeviceLocation): void => {
  try {
    window.localStorage.setItem(
      DEVICE_LOCATION_STORAGE_KEY,
      JSON.stringify(location)
    );
  } catch (e) {
    // storage unavailable: only this session keeps the value
  }
};

export interface IpAddressState {
  publicIp?: string;
  deviceLocation?: DeviceLocation;
  publicIpLoading: boolean;
  vpnIp: string;
  vpnIpLoading: boolean;
  /**
   * Country the VPN IP is located in, i.e. the exit node's country. This is
   * the only source of a location for a custom exit node that is not in the
   * published exit node list.
   */
  vpnCountry?: string;
  /**
   * Location of the VPN IP: where the exit node is when it is not in the
   * published exit node list (live world map marker).
   */
  vpnLocation?: DeviceLocation;
}

const initialState: IpAddressState = {
  publicIp: readLastPublicIp(),
  deviceLocation: readLastDeviceLocation(),
  publicIpLoading: false,
  vpnIp: DEFAULT_VPN_IP,
  vpnIpLoading: false,
  vpnCountry: undefined,
  vpnLocation: undefined
};

export const ipAddressSlice = createSlice({
  name: 'ipAddress',
  initialState,
  reducers: {
    markPublicIpLoading(state, action: PayloadAction<boolean>) {
      state.publicIpLoading = action.payload;
      return state;
    },
    setPublicIp(state, action: PayloadAction<string>) {
      state.publicIp = action.payload;
      state.publicIpLoading = false;
      return state;
    },
    setDeviceLocation(state, action: PayloadAction<DeviceLocation>) {
      state.deviceLocation = action.payload;
      return state;
    },
    markVpnIpLoading(state, action: PayloadAction<boolean>) {
      state.vpnIpLoading = action.payload;
      if (action.payload) {
        // a new lookup means a new exit: the old country no longer applies
        state.vpnCountry = undefined;
        state.vpnLocation = undefined;
      }
      return state;
    },
    setVpnIp(
      state,
      action: PayloadAction<{
        ip: string;
        country?: string;
        location?: DeviceLocation;
      }>
    ) {
      state.vpnIp = action.payload.ip;
      state.vpnCountry = action.payload.country;
      state.vpnLocation = action.payload.location;
      state.vpnIpLoading = false;
      return state;
    },
    resetVpnIp(state) {
      state.vpnIp = DEFAULT_VPN_IP;
      state.vpnCountry = undefined;
      state.vpnLocation = undefined;
      state.vpnIpLoading = false;
      return state;
    }
  }
});

export const {
  markPublicIpLoading,
  setPublicIp,
  setDeviceLocation,
  markVpnIpLoading,
  setVpnIp,
  resetVpnIp
} = ipAddressSlice.actions;

export const selectIpAddress = (state: RootState): IpAddressState =>
  state.ipAddress;
