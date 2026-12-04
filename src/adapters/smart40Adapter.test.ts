import { describe, expect, it } from 'vitest';
import {
  mapConnectionState,
  mapMachineMode,
  mapMachineState,
} from './smart40Adapter';

describe('smart40Adapter mappings', () => {
  it('maps OperatingMode to internal MachineMode', () => {
    expect(mapMachineMode('AUTOMATIC')).toBe('AUTO');
    expect(mapMachineMode('MANUAL')).toBe('MANUAL');
    expect(mapMachineMode('MAINTENANCE')).toBe('SEMI_AUTO');
  });

  it('maps MachineStatus and emergency/alarm flags to internal MachineState', () => {
    expect(
      mapMachineState({
        station: 'estoque',
        status: 'RUNNING',
        mode: 'AUTOMATIC',
        emergencyActive: false,
        safetyInterlockOk: true,
        alarmCodes: [],
      }),
    ).toBe('RUNNING');

    expect(
      mapMachineState({
        station: 'estoque',
        status: 'IDLE',
        mode: 'MANUAL',
        emergencyActive: true,
        safetyInterlockOk: false,
        alarmCodes: [],
      }),
    ).toBe('EMERGENCY');

    expect(
      mapMachineState({
        station: 'processo',
        status: 'IDLE',
        mode: 'MANUAL',
        emergencyActive: false,
        safetyInterlockOk: true,
        alarmCodes: ['A-101'],
      }),
    ).toBe('ALARM');

    expect(
      mapMachineState({
        station: 'montagem',
        status: 'OFFLINE',
        mode: 'MANUAL',
        emergencyActive: false,
        safetyInterlockOk: false,
        alarmCodes: [],
      }),
    ).toBe('STOPPED');
  });

  it('maps ConnectionState to HmiConnectionState', () => {
    expect(mapConnectionState('CONNECTED')).toBe('CONNECTED');
    expect(mapConnectionState('CONNECTING')).toBe('RECONNECTING');
    expect(mapConnectionState('DISCONNECTED')).toBe('DISCONNECTED');
    expect(mapConnectionState('STALE')).toBe('DISCONNECTED');
  });
});
