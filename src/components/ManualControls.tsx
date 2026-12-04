import type { HmiCommand } from '../domain/hmi';

interface ManualControlsProps {
  startBlockReason: string | null;
  integrationMode: 'bus' | 'mock';
  onCommand: (command: HmiCommand) => void;
}

export function ManualControls({
  startBlockReason,
  integrationMode,
  onCommand,
}: ManualControlsProps) {
  const isMock = integrationMode === 'mock';

  return (
    <section className="smart-card">
      <h2 className="smart-card-title">
        {isMock
          ? 'Comandos da botoeira — simulação local'
          : 'Comandos da botoeira — barramento SMART 4.0'}
      </h2>
      {startBlockReason && <p className="ihm-block-reason">START bloqueado: {startBlockReason}</p>}
      <div className="ihm-actions">
        <button
          type="button"
          className="smart-btn smart-btn--ok"
          disabled={Boolean(startBlockReason)}
          title={startBlockReason ?? 'Iniciar ciclo'}
          onClick={() => onCommand('START')}
        >
          START
        </button>
        <button type="button" className="smart-btn smart-btn--warning" onClick={() => onCommand('STOP')}>
          STOP
        </button>
        <button type="button" className="smart-btn smart-btn--primary" onClick={() => onCommand('RESET')}>
          RESET
        </button>
        <button
          type="button"
          className="smart-btn"
          disabled={!isMock}
          title={isMock ? 'Setup local' : 'SETUP não mapeado no contrato v0.2.0'}
          onClick={() => onCommand('SETUP')}
        >
          SETUP
        </button>
        <button type="button" className="smart-btn" onClick={() => onCommand('DESLIGA')}>
          DESLIGA
        </button>
        <button
          type="button"
          className="smart-btn smart-btn--danger"
          onClick={() => onCommand('EMERGENCY_STOP')}
        >
          {isMock ? 'E-STOP (MOCK)' : 'E-STOP'}
        </button>
      </div>
    </section>
  );
}
