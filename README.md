# IHM Siemens — Módulo G2

Interface da IHM Siemens integrada ao barramento de eventos `@ffe-senai/smart40`
para operação no App Shell (`ffe-senai/estacao-smart`), com modo de simulação local
(mock) preservado para testes isolados.

## Integração com o repositório núcleo (`estacao-smart`)

- `src/adapters/smart40Adapter.ts` assina os eventos `machine.telemetry`,
  `robot.telemetry`, `connection.state`, `command.ack` e `smart40-safe-state`
  do App Shell e publica comandos `command.requested` com `station`, `action`,
  `sourceModule: 'ihm'` e `simulation`.
- `src/domain/hmi.ts` contém o modelo interno de UI e regras de ciclo de vida de alarmes.
- `src/mocks/hmiDevMocks.ts` mantém os cenários locais de desenvolvimento.
- `src/ModuleBridge.tsx` e `vite.config.ts` expõem o remote Module Federation (`smart40` → `.` → `dist/remoteEntry.js`).

> Não inferimos `robotAtHome` a partir de ângulos de juntas nem mapeamos campos fora do contrato.
> ACK de alarme na lista é ciência local do operador; `RESET` é enviado ao barramento e a
> normalização depende da telemetria retornada pelo agente/CLP.

## Desenvolvimento e validação

- `npm run dev` inicia a interface local na porta `5001`.
- `npm test` executa os testes unitários (`src/**/*.test.ts`).
- `npm run check` executa TypeScript (`tsc --noEmit`) e ESLint.
- `npm run build` valida e gera o bundle em `dist/remoteEntry.js`.
