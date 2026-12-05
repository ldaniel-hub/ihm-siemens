import {
  createEvent,
  emit,
  on,
  type CommandAckEvent,
  type ConnectionState,
  type MachineStatus,
  type MachineTelemetryEvent,
  type OperatingMode,
  type RobotTelemetryEvent,
} from '@ffe-senai/smart40';
import type {
  ActiveAlarmSignal,
  HmiCommand,
  HmiConnectionState,
  HmiTelemetry,
  MachineMode,
  MachineState,
} from '../domain/hmi';

export const SMART40_STATIONS = ['estoque', 'processo', 'montagem', 'expedicao'] as const;
export type StationId = (typeof SMART40_STATIONS)[number];

export type BusCommandAction = 'START' | 'STOP' | 'RESET' | 'EMERGENCY_STOP';

export interface SafeReason {
  code: string;
  message: string;
  station?: StationId;
}

export interface SafeStateSnapshot {
  active: boolean;
  reasons: readonly SafeReason[];
  stale: boolean;
  since?: string;
  frozenAt?: string;
}

export interface StationTelemetrySummary {
  station: StationId;
  status: MachineStatus | 'OFFLINE';
  mode: OperatingMode;
  emergencyActive: boolean;
  safetyInterlockOk: boolean;
  alarmCodes: string[];
  timestamp: string;
}

export interface Smart40BusSnapshot {
  activeStation: StationId;
  stations: Partial<Record<StationId, StationTelemetrySummary>>;
  telemetry: HmiTelemetry;
  rawStatus: MachineStatus | 'OFFLINE';
  rawConnectionState: ConnectionState;
  robotStatus: RobotTelemetryEvent['data']['programStatus'] | null;
  lastAck: CommandAckEvent['data'] | null;
  safeState: SafeStateSnapshot | null;
  hasBusTelemetry: boolean;
}

export interface Smart40Adapter {
  subscribe(listener: (snapshot: Smart40BusSnapshot) => void): () => void;
  setActiveStation(station: StationId): void;
  dispatchCommand(
    command: HmiCommand,
    options?: { station?: StationId; simulation?: boolean },
  ): { commandId: string; action: BusCommandAction } | null;
}

type MachineTelemetryDataV2 = Omit<MachineTelemetryEvent['data'], 'status'> & {
  station?: StationId;
  status: MachineStatus | 'OFFLINE';
};

const SAFE_STATE_KEY = '__smart40SafeState__';
const SAFE_STATE_EVENT = 'smart40-safe-state';

const COMMAND_ACTION_MAP: Partial<Record<HmiCommand, BusCommandAction>> = {
  START: 'START',
  STOP: 'STOP',
  RESET: 'RESET',
  DESLIGA: 'STOP',
  EMERGENCY_STOP: 'EMERGENCY_STOP',
};

export function readGlobalSafeState(): SafeStateSnapshot | null {
  const store = globalThis as Record<string, unknown>;
  const value = store[SAFE_STATE_KEY];
  if (!value || typeof value !== 'object') return null;
  return value as SafeStateSnapshot;
}

export function mapMachineMode(mode: OperatingMode): MachineMode {
  if (mode === 'AUTOMATIC') return 'AUTO';
  if (mode === 'MAINTENANCE') return 'SEMI_AUTO';
  return 'MANUAL';
}

export function mapMachineState(data: MachineTelemetryDataV2): MachineState {
  if (data.emergencyActive || data.status === 'EMERGENCY') return 'EMERGENCY';
  if (data.status === 'ALARM' || data.status === 'SAFETY_FAULT' || data.alarmCodes.length > 0) {
    return 'ALARM';
  }
  if (data.status === 'RUNNING') return 'RUNNING';
  return 'STOPPED';
}

export function mapConnectionState(state: ConnectionState): HmiConnectionState {
  if (state === 'CONNECTED') return 'CONNECTED';
  if (state === 'CONNECTING') return 'RECONNECTING';
  return 'DISCONNECTED';
}

function buildTelemetryForStation(
  station: StationId,
  summary: StationTelemetrySummary | undefined,
  connectionState: ConnectionState,
  robotStatus: RobotTelemetryEvent['data']['programStatus'] | null,
): HmiTelemetry {
  if (!summary) {
    return {
      timestamp: new Date().toISOString(),
      machineMode: 'MANUAL',
      machineState: 'STOPPED',
      safetyOk: 'UNKNOWN',
      robotAtHome: 'UNKNOWN',
      modulesMounted: 'UNKNOWN',
      connectionState: mapConnectionState(connectionState),
      activeAlarms: [],
    };
  }

  const safetyKnown = summary.status !== 'UNKNOWN' && summary.status !== 'OFFLINE';
  const safetyOk = !safetyKnown
    ? 'UNKNOWN'
    : summary.safetyInterlockOk && !summary.emergencyActive
      ? 'CONFIRMED'
      : 'NOT_CONFIRMED';

  const activeAlarms: ActiveAlarmSignal[] = summary.alarmCodes.map((code) => ({
    id: `${station}:${code}`,
    message: `Estação ${station}: código de alarme ${code}`,
  }));

  if (summary.emergencyActive && activeAlarms.length === 0) {
    activeAlarms.push({
      id: `${station}:EMERGENCY`,
      message: `Estação ${station}: parada de emergência ativa`,
    });
  }

  return {
    timestamp: summary.timestamp,
    machineMode: mapMachineMode(summary.mode),
    machineState: mapMachineState({
      station,
      status: summary.status,
      mode: summary.mode,
      emergencyActive: summary.emergencyActive,
      safetyInterlockOk: summary.safetyInterlockOk,
      alarmCodes: summary.alarmCodes,
    }),
    safetyOk,
    robotAtHome: robotStatus === 'FAULT' ? 'NOT_CONFIRMED' : 'UNKNOWN',
    modulesMounted: 'UNKNOWN',
    connectionState: mapConnectionState(connectionState),
    activeAlarms,
  };
}

export function createSmart40Adapter(initialStation: StationId = 'estoque'): Smart40Adapter {
  let activeStation: StationId = initialStation;
  const stations: Partial<Record<StationId, StationTelemetrySummary>> = {};
  let rawConnectionState: ConnectionState = readGlobalSafeState() ? 'CONNECTING' : 'DISCONNECTED';
  let robotStatus: RobotTelemetryEvent['data']['programStatus'] | null = null;
  let lastAck: CommandAckEvent['data'] | null = null;
  let safeState: SafeStateSnapshot | null = readGlobalSafeState();
  let hasBusTelemetry = false;
  const listeners = new Set<(snapshot: Smart40BusSnapshot) => void>();

  const getSnapshot = (): Smart40BusSnapshot => {
    const activeSummary = stations[activeStation];
    return {
      activeStation,
      stations: { ...stations },
      telemetry: buildTelemetryForStation(
        activeStation,
        activeSummary,
        rawConnectionState,
        robotStatus,
      ),
      rawStatus: activeSummary?.status ?? 'UNKNOWN',
      rawConnectionState,
      robotStatus,
      lastAck,
      safeState,
      hasBusTelemetry,
    };
  };

  const notifyListeners = () => {
    const snapshot = getSnapshot();
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);

      const offMachine = on('machine.telemetry', (event) => {
        const data = event.data as MachineTelemetryDataV2;
        const station: StationId =
          data.station && SMART40_STATIONS.includes(data.station) ? data.station : activeStation;

        stations[station] = {
          station,
          status: data.status,
          mode: data.mode,
          emergencyActive: data.emergencyActive,
          safetyInterlockOk: data.safetyInterlockOk,
          alarmCodes: data.alarmCodes,
          timestamp: event.timestamp,
        };
        hasBusTelemetry = true;
        if (rawConnectionState === 'DISCONNECTED' || rawConnectionState === 'CONNECTING') {
          rawConnectionState = 'CONNECTED';
        }
        notifyListeners();
      });

      const offRobot = on('robot.telemetry', (event) => {
        robotStatus = event.data.programStatus;
        hasBusTelemetry = true;
        notifyListeners();
      });

      const offConnection = on('connection.state', (event) => {
        rawConnectionState = event.data.state;
        notifyListeners();
      });

      const offAck = on('command.ack', (event) => {
        lastAck = event.data;
        notifyListeners();
      });

      const onSafeState = () => {
        safeState = readGlobalSafeState();
        notifyListeners();
      };
      window.addEventListener(SAFE_STATE_EVENT, onSafeState);

      listener(getSnapshot());

      return () => {
        listeners.delete(listener);
        offMachine();
        offRobot();
        offConnection();
        offAck();
        window.removeEventListener(SAFE_STATE_EVENT, onSafeState);
      };
    },

    setActiveStation(station) {
      activeStation = station;
      notifyListeners();
    },

    dispatchCommand(command, options = {}) {
      const action = COMMAND_ACTION_MAP[command];
      if (!action) return null;

      const station = options.station ?? activeStation;
      const simulation = options.simulation ?? true;
      const commandId = crypto.randomUUID();

      const baseEvent = createEvent('command.requested', {
        commandId,
        target: 'machine',
        action,
        sourceModule: 'ihm',
        simulation: true,
      });

      const event = {
        ...baseEvent,
        schemaVersion: '0.2.0',
        data: {
          ...baseEvent.data,
          ...(action === 'EMERGENCY_STOP' ? {} : { station }),
          simulation,
        },
      } as unknown as Parameters<typeof emit>[0];

      emit(event);
      return { commandId, action };
    },
  };
}
