import { useEffect, useMemo, useReducer, useState } from 'react';
import './styles/theme.css';
import './styles/App.css';
import {
  createSmart40Adapter,
  readGlobalSafeState,
  SMART40_STATIONS,
  type Smart40BusSnapshot,
  type StationId,
} from './adapters/smart40Adapter';
import { AlarmList } from './components/AlarmList';
import { ManualControls } from './components/ManualControls';
import { RecoveryChecklist } from './components/RecoveryChecklist';
import { StatusHeader } from './components/StatusHeader';
import { getStartBlockReason, reduceHmiState, type HmiCommand } from './domain/hmi';
import {
  createHmiMockTelemetry,
  createInitialHmiMockState,
  isHmiMockScenario,
  type HmiMockScenario,
} from './mocks/hmiDevMocks';

const STATION_LABELS: Record<StationId, string> = {
  estoque: 'Estoque',
  processo: 'Processo',
  montagem: 'Montagem',
  expedicao: 'Expedição',
};

function getBusStartBlockReason(snapshot: Smart40BusSnapshot): string | null {
  const { telemetry, safeState } = snapshot;

  if (safeState?.active) {
    const firstReason = safeState.reasons[0]?.message;
    return firstReason ? `Safe State: ${firstReason}` : 'Safe State ativo no App Shell';
  }
  if (telemetry.connectionState !== 'CONNECTED') return 'Telemetria sem conexão confirmada';
  if (telemetry.machineState === 'EMERGENCY') return 'Parada de emergência ativa';
  if (telemetry.machineState === 'ALARM' || telemetry.activeAlarms.length > 0) return 'Alarme ativo';
  if (telemetry.machineState === 'RUNNING') return 'Máquina já está em operação';
  if (telemetry.safetyOk !== 'CONFIRMED') return 'SEGURANÇA OK não confirmada';

  return null;
}

export default function App() {
  const adapter = useMemo(() => createSmart40Adapter('estoque'), []);
  const [busSnapshot, setBusSnapshot] = useState<Smart40BusSnapshot | null>(null);
  const [integrationMode, setIntegrationMode] = useState<'bus' | 'mock'>(() =>
    readGlobalSafeState() ? 'bus' : 'mock',
  );
  const [simulateCommands, setSimulateCommands] = useState<boolean>(false);

  const [mockState, dispatchMock] = useReducer(reduceHmiState, undefined, createInitialHmiMockState);
  const [busState, dispatchBus] = useReducer(reduceHmiState, undefined, createInitialHmiMockState);
  const [scenario, setScenario] = useState<HmiMockScenario>('normal');
  const [lastCommand, setLastCommand] = useState<string | null>(null);

  useEffect(() => {
    return adapter.subscribe((snapshot) => {
      setBusSnapshot(snapshot);
      dispatchBus({ type: 'TELEMETRY_RECEIVED', telemetry: snapshot.telemetry });
      if (snapshot.hasBusTelemetry) {
        setIntegrationMode('bus');
      }
    });
  }, [adapter]);

  const activeState = integrationMode === 'bus' ? busState : mockState;
  const activeDispatch = integrationMode === 'bus' ? dispatchBus : dispatchMock;

  const startBlockReason =
    integrationMode === 'bus' && busSnapshot
      ? getBusStartBlockReason(busSnapshot)
      : getStartBlockReason(mockState);

  const handleScenarioChange = (nextScenario: HmiMockScenario) => {
    setScenario(nextScenario);
    dispatchMock({
      type: 'TELEMETRY_RECEIVED',
      telemetry: createHmiMockTelemetry(nextScenario),
    });
  };

  const handleStationChange = (station: StationId) => {
    adapter.setActiveStation(station);
  };

  const handleCommand = (command: HmiCommand) => {
    if (command === 'START' && startBlockReason) return;

    if (integrationMode === 'bus') {
      const dispatched = adapter.dispatchCommand(command, {
        station: busSnapshot?.activeStation ?? 'estoque',
        simulation: simulateCommands,
      });
      if (dispatched) {
        setLastCommand(
          `${dispatched.action} (${dispatched.commandId.slice(0, 8)} • ${
            simulateCommands ? 'simulado' : 'real'
          })`,
        );
      } else {
        setLastCommand(`${command} (não mapeado para o barramento)`);
      }
      return;
    }

    dispatchMock({ type: 'OPERATOR_COMMAND_SELECTED', command });
    setLastCommand(command);
  };

  return (
    <div className="smart-hmi-root">
      <main className="ihm-container">
        <div className="ihm-page-heading">
          <div>
            <p className="ihm-eyebrow">MÓDULO G2</p>
            <h1>IHM Siemens — Controle da Estação</h1>
          </div>
          <div className="ihm-heading-badges">
            <span
              className={`smart-status-pill ${
                integrationMode === 'bus'
                  ? busSnapshot?.telemetry.connectionState === 'CONNECTED'
                    ? 'smart-status-pill--ok'
                    : 'smart-status-pill--warning'
                  : 'smart-status-pill--warning'
              }`}
              role="status"
            >
              {integrationMode === 'bus'
                ? `INTEGRADO (SMART40 • ${busSnapshot?.rawConnectionState ?? 'CONECTANDO'})`
                : 'MODO SIMULAÇÃO (MOCK)'}
            </span>
            <button
              type="button"
              className="smart-btn"
              onClick={() => setIntegrationMode((mode) => (mode === 'bus' ? 'mock' : 'bus'))}
            >
              {integrationMode === 'bus' ? 'Usar Mock Local' : 'Conectar ao Bus'}
            </button>
          </div>
        </div>

        {integrationMode === 'bus' && busSnapshot ? (
          <section className="smart-card ihm-bus-controls" aria-label="Estações SMART 4.0">
            <div className="ihm-station-row">
              <span className="ihm-status-label">Estação ativa</span>
              <div className="ihm-station-tabs">
                {SMART40_STATIONS.map((station) => {
                  const summary = busSnapshot.stations[station];
                  const isActive = busSnapshot.activeStation === station;
                  return (
                    <button
                      key={station}
                      type="button"
                      className={`smart-btn ${isActive ? 'smart-btn--primary' : ''}`}
                      onClick={() => handleStationChange(station)}
                    >
                      {STATION_LABELS[station]}
                      {summary ? ` (${summary.status})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="ihm-sim-toggle">
              <input
                type="checkbox"
                checked={simulateCommands}
                onChange={(event) => setSimulateCommands(event.target.checked)}
              />
              Enviar comandos como simulação (`simulation: true`)
            </label>
            {busSnapshot.safeState?.active && (
              <p className="ihm-block-reason" role="status">
                Safe State ativo: {busSnapshot.safeState.reasons.map((r) => r.message).join(' | ')}
              </p>
            )}
          </section>
        ) : (
          <section className="smart-card ihm-mock-controls" aria-label="Cenários simulados">
            <label htmlFor="mock-scenario">Cenário de telemetria simulada</label>
            <select
              id="mock-scenario"
              value={scenario}
              onChange={(event) => {
                const nextScenario = event.target.value;
                if (isHmiMockScenario(nextScenario)) handleScenarioChange(nextScenario);
              }}
            >
              <option value="normal">Normal</option>
              <option value="alarm">Alarme ativo</option>
              <option value="emergency">Emergência</option>
              <option value="unknown-readiness">Prontidão desconhecida</option>
              <option value="disconnected">Conexão perdida</option>
            </select>
          </section>
        )}

        <StatusHeader
          telemetry={activeState.telemetry}
          stationLabel={
            integrationMode === 'bus' && busSnapshot
              ? STATION_LABELS[busSnapshot.activeStation]
              : undefined
          }
          rawStatus={integrationMode === 'bus' ? busSnapshot?.rawStatus : undefined}
          rawConnectionState={integrationMode === 'bus' ? busSnapshot?.rawConnectionState : undefined}
        />
        <RecoveryChecklist machineState={activeState.telemetry.machineState} />
        <ManualControls
          startBlockReason={startBlockReason}
          integrationMode={integrationMode}
          onCommand={handleCommand}
        />
        <AlarmList
          alarms={activeState.alarms}
          onAck={(alarmId) => activeDispatch({ type: 'ACKNOWLEDGE_ALARM_LOCALLY', alarmId })}
          onClear={() => activeDispatch({ type: 'CLEAR_RESOLVED_ACKNOWLEDGED_ALARMS' })}
        />

        {integrationMode === 'mock' ? (
          <p className="ihm-mock-disclaimer">
            Nenhum dado de PLC é recebido e nenhum comando é enviado ao barramento. As ações
            abaixo servem apenas para validar a interface.
          </p>
        ) : (
          busSnapshot?.lastAck && (
            <p className="ihm-ack-status" role="status">
              Último ACK ({busSnapshot.lastAck.commandId.slice(0, 8)}):{' '}
              <strong>{busSnapshot.lastAck.result}</strong>
              {busSnapshot.lastAck.message ? ` — ${busSnapshot.lastAck.message}` : ''}
            </p>
          )
        )}
        {lastCommand && (
          <p role="status">
            {integrationMode === 'bus'
              ? `Último comando enviado ao barramento: ${lastCommand}`
              : `Última ação simulada localmente: ${lastCommand}`}
          </p>
        )}
      </main>
    </div>
  );
}
