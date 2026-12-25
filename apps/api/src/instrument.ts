/** `node --import` 로 앱보다 먼저 돈다. 자동 계측은 `pg`, `http`, pino 보다 먼저 훅을 걸어야 해서, 여기서는 그것들을 가져오지 않는다. */
import { readFileSync } from 'node:fs'
import { checkConfig } from '@sillplate/config'
import { telemetryConfig } from '@sillplate/telemetry/config'
import { startTelemetry } from '@sillplate/telemetry/otel'

// 값이 틀렸으면 계측 없이 넘어간다. 오류는 앱의 설정 검증이 다른 것과 함께 알린다.
const result = checkConfig({ core: [telemetryConfig] })
const values = (result.ok ? result.values : {}) as Record<string, string | undefined>
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

export const telemetry = await startTelemetry({
  serviceName: values.OTEL_SERVICE_NAME ?? 'wirebound',
  serviceVersion: version,
  endpoint: values.OTEL_EXPORTER_OTLP_ENDPOINT,
})
