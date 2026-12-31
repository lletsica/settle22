# Guía del proyecto settle22

> Documento de traspaso técnico. Objetivo: que una persona nueva pueda entender el proyecto, ejecutar lo que existe hoy y continuar el trabajo sin depender del contexto previo.

## 1. Resumen

**settle22** es un adaptador open source para conectar mensajes de pago **ISO 20022** con liquidación en **stablecoins (USDC)** sobre cadenas EVM (Base como primer objetivo).

Problema que resuelve: los bancos/sistemas de pago hablan ISO 20022 (`pacs.008`, `pacs.002`, etc.) y las redes on-chain hablan de transferencias, finality, reorgs e idempotencia. Hoy cada empresa implementa ese puente a mano. settle22 busca ofrecer una implementación abierta, estándar y reutilizable.

### Estado actual (a la fecha de este documento)

- **M1 (completo):** parseo y validación de ISO 20022 `pacs.008` (instrucción de transferencia) y `pacs.002` (reporte de estado).
- **M2 (completo):** motor de settlement con máquina de estados, idempotencia y puertos inyectables (sin integración real con cadena). Cubierto por tests.
- **M3 (completo):** mapeo de resultado de settlement → `pacs.002` con reason codes, caso DUPL explícito y demo CLI sin red (`npm run demo`). Cubierto por tests.

La fuente de verdad funcional para el alcance de Stage 1 es `docs/SPEC.md`.

## 2. Cómo ejecutar el proyecto

Requisitos: Node.js `>= 20` (ver `package.json#engines`).

```bash
npm install
npm run build   # type-check + compilación TypeScript a dist/
npm test        # ejecuta la suite con el runner nativo de Node sobre tests TS (tsx)
npm run demo -- test/fixtures/pacs008.valid.xml   # demo punta a punta, sin red
```

Notas:
- `npm run build` ejecuta `tsc` (compila `src/` a `dist/` y genera `.d.ts`).
- `npm test` ejecuta `tsx --test test/*.test.ts`.
- `npm run demo` ejecuta `tsx src/cli-entry.ts`: recibe un `pacs.008`, corre el motor de settlement con store en memoria y un executor fake, e imprime el `pacs.002` resultante en JSON. Flags: `--recipient`, `--tx-hash`, `--confirm PENDING|FINALIZED|REVERTED`.
- No hay linter configurado todavía (`npm run lint` es un placeholder).

## 3. Modelo mental / arquitectura

Flujo objetivo (Stage 1, según SPEC):

```text
ISO 20022 pacs.008
        │
        ▼
  Parser/Validator  ──▶  Settlement Engine  ──▶  Chain (USDC / Base)
  (pacs.008)              idempotencia,             │
                          retries, finality          ▼
                                │              Status Mapper ──▶ pacs.002
                                └───────────────────┘
```

Decisiones de diseño importantes (ya reflejadas en código/SPEC):
- **El mensaje ISO 20022 es la fuente de verdad**; la cadena es un detalle de ejecución.
- **Idempotencia por diseño**: un reintento con la misma clave no debe volver a ejecutar la liquidación.
- **Finality-aware**: una confirmación no equivale a pago liquidado; solo `FINALIZED` (con finalidad satisfecha) habilita `ACSC`.
- **Validación estricta pero reportada**: las funciones `parseAndValidate*` no lanzan por errores de validación/formato; devuelven errores estructurados. Los `parse*` sí lanzan `XmlParseError` ante XML malformado.
- **Montos como string**: el XML se parsea sin coerción numérica para no perder precisión decimal.

## 4. Estructura del repositorio (archivo por archivo)

### 4.1 Raíz

| Archivo | Qué hace | Por qué existe |
|---|---|---|
| `package.json` | Manifiesto del paquete: nombre (`settle22`), versión `0.1.0`, ESM (`"type": "module"`), entrypoints (`dist/index.js` / tipos), scripts (`build`, `test`, `lint`), engines (`node >=20`), dependencia runtime `fast-xml-parser` y devDeps (`typescript`, `tsx`, `@types/node`). | Define cómo se construye, prueba y consume la librería; declara el runtime mínimo y la única dependencia necesaria para parsear XML. |
| `package-lock.json` | Lockfile de npm con el árbol exacto de dependencias. | Garantiza instalaciones reproducibles. |
| `tsconfig.json` | Configuración de TypeScript: `target ES2022`, `module/moduleResolution NodeNext`, `rootDir src`, `outDir dist`, `declaration: true`, `strict: true`. Incluye solo `src`. | Compila a ESM compatible con Node moderno, genera tipos para consumidores y fuerza tipado estricto. |
| `.gitignore` | Ignora `node_modules/`, `dist/`, `*.tsbuildinfo`, `.env*` (excepto `.env.example`), logs, cobertura y archivos de OS/editor. | Evita versionar artefactos generados, secretos y ruido local. |
| `LICENSE` | Licencia Apache 2.0. | Permite adopción enterprise con grant explícito de patentes y términos claros. |
| `CONTRIBUTING.md` | Reglas de contribución: mantener la spec sincronizada, no romper idempotencia, tests ante cambios de comportamiento/mapeo, commits convencionales, reporte privado de issues de seguridad. | Alinea contribuciones con los invariantes críticos del dominio (settlement/idempotencia). |
| `README.md` | Presentación del proyecto: problema, alcance de Stage 1, arquitectura, quickstart, ejemplo de uso de M1, roadmap (M1/M2/M3) y principios. | Punto de entrada para usuarios/contribuidores; muestra el estado real y cómo usar la API actual. |

### 4.2 `docs/`

| Archivo | Qué hace | Por qué existe |
|---|---|---|
| `docs/SPEC.md` | Especificación funcional de Stage 1: alcance (`pacs.008` → USDC en Base → `pacs.002`), supuestos A1–A5, versiones objetivo, mapeo de campos (`pacs.008` → instrucción de settlement), mapeo de estados a `pacs.002` (ACSP/PDNG/ACSC/RJCT), códigos de razón, modelo de idempotencia, máquina de estados, no-objetivos y preguntas abiertas. | Es la fuente de verdad del comportamiento esperado. El código y los tests deben seguirla; cualquier cambio de comportamiento debe reflejarse aquí. |
| `docs/grant-proposal.md` | Propuesta/plan de grant (Stage 1): problema, entregables y milestones. | Contexto de planificación/financiamiento; útil para entender el alcance y prioridades originales. |

### 4.3 `src/` (código fuente de la librería)

| Archivo | Qué hace | Por qué existe |
|---|---|---|
| `src/index.ts` | Punto de entrada público del paquete. Reexporta `xml`, `result`, `codes`, `pacs008`, `pacs002`, `settlement` y expone `VERSION = "0.1.0"`. | Define la API pública de la librería (lo que los consumidores importan desde `settle22`). Centraliza exports para mantener imports estables. |
| `src/xml.ts` | Capa de parseo XML. Define `XmlParseError`; configura `fast-xml-parser` (`ignoreAttributes:false`, `attributeNamePrefix:"@_"`, `removeNSPrefix:true`, `parseTagValue:false`, `trimValues:true`); expone `parseXml()` (valida well-formedness y parsea), `toArray()` (normaliza item/array), `text()` (lee contenido textual, incluso `#text`) y `attr()` (lee atributos como `Ccy`). | Aísla los detalles del parser y las particularidades del XML ISO 20022: namespaces, atributos, nodos repetibles y, sobre todo, preservación de montos como string (sin pérdida por float). |
| `src/codes.ts` | Constantes/regex de validación y catálogo de estados: `MAX35_TEXT` (35), `ISO_DATETIME_RE`, `CURRENCY_RE` (ISO 4217 de 3 letras), `AMOUNT_RE` (decimal positivo, hasta 5 decimales), `UETR_RE` (UUID), `PACS002_STATUS_CODES` (`ACCP, ACSC, ACSP, ACTC, ACWC, PDNG, RCVD, RJCT`). | Centraliza reglas de formato/catálogos para que parser/validador sean consistentes y fáciles de mantener; evita “magic strings/regex” dispersos. |
| `src/result.ts` | Tipos de error de validación: `ValidationErrorCode` (union estable), `ValidationError` (`code`, `path`, `message`) y el helper `validationError()`. | Estandariza la forma de reportar errores (código + ruta + mensaje) para que el consumidor pueda manejarlos programáticamente (no solo por texto). |
| `src/pacs008.ts` | Modelo y lógica de `pacs.008`: interfaces (`Pacs008GroupHeader`, `Pacs008Transaction`, `Pacs008`, `Pacs008ParseResult`), `parsePacs008()` (extrae `GrpHdr` y `CdtTrfTxInf`), `validatePacs008()` (reglas de presencia/formato/longitud/rango) y `parseAndValidatePacs008()` (orquesta parseo+validación; captura `XmlParseError` y lo devuelve como `XML_MALFORMED`). | Implementa M1 para el mensaje de entrada: convierte XML en una estructura tipada y valida campos críticos (MsgId, fecha, NbOfTxs, EndToEndId, monto, moneda, UETR). Es la puerta de entrada al flujo de settlement. |
| `src/pacs002.ts` | Modelo y lógica de `pacs.002`: interfaces (`Pacs002GroupHeader`, `Pacs002Transaction`, `Pacs002`, `Pacs002ParseResult`), `parsePacs002()` (extrae `GrpHdr`, `OrgnlGrpInfAndSts.GrpSts`, `TxInfAndSts`), `validatePacs002()` (MsgId/fecha, status conocido, requerimiento de status a nivel tx o grupo) y `parseAndValidatePacs002()`. | Implementa M1 para el mensaje de estado: permite leer/validar reportes de estado (y sienta la base para emitirlos en M3). |
| `src/settlement.ts` | Motor mínimo de settlement (M2) endurecido en P1: tipos de estado (`RECEIVED/VALIDATED/SUBMITTED/FINALIZED/REJECTED`), `SettlementInstruction/Record`, puertos `ChainExecutor` (`submit`/`confirm` con `PENDING|FINALIZED|REVERTED`) y `SettlementStore` (`get/put`); `createInMemorySettlementStore()`; `idempotencyKeyFor()` (UETR o `MsgId:EndToEndId`); `buildInstruction()` (mapea tx+header a instrucción; A2: dirección del beneficiario se recibe por parámetro); `executeSettlement()` (idempotente: duplicado terminal devuelve registro; duplicado `SUBMITTED` reanuda confirmación; nuevo flujo RECEIVED→VALIDATED→SUBMITTED→confirmación; validaciones previas de clave, dirección EVM y monto USDC; revert/missing hash → `REJECTED`); `TransientChainError` y `RetryPolicy` (retries con backoff exponencial sobre `confirm`, nunca sobre `submit`). | Implementa el núcleo de negocio de M2 desacoplado de infraestructura: la idempotencia y la máquina de estados viven aquí, mientras cadena y persistencia se inyectan. Permite probar el comportamiento crítico sin red real. |
| `src/status-mapper.ts` | Mapper (M3): `SETTLEMENT_STATE_STATUS` (estado → `ACSP/PDNG/ACSC/RJCT`), `Pacs002Correlation`, `mapSettlementToPacs002()` (traduce `SettlementRecord` a `pacs.002`; expone `duplicate`) y `rejectPacs008()` (fallas de validación → `RJCT/FF01` con narrativa). | Materializa SPEC §5/§6: convierte el resultado del motor en el reporte ISO 20022 de salida, con reason codes y caso DUPL sin rechazar. |
| `src/demo.ts` | `runSettlementDemo(xml, options)`: flujo punta a punta con store en memoria y `ChainExecutor` fake; parsea/valida `pacs.008`, ejecuta settlement por transacción y arma el `pacs.002` combinado. | Es la lógica reusable del demo (testeable sin CLI ni red), separada del entrypoint. |
| `src/cli.ts` | `parseArgs()`, `USAGE` y `main()` del demo CLI: lee un `pacs.008`, invoca `runSettlementDemo`, imprime JSON y define exit code (0 ok/pending, 1 RJCT, 2 uso/IO). | Entrypoint testeable: la lógica de parsing/IO se prueba sin procesos. |
| `src/cli-entry.ts` | Wrapper ejecutable que llama `main(process.argv.slice(2))` y setea `process.exitCode`. | Permite `npm run demo` sin mezclar side effects en el módulo testeable. |

### 4.4 `test/` (tests y fixtures)

Los tests usan el runner nativo de Node (`node:test` / `node:assert/strict`) y se ejecutan sobre TypeScript vía `tsx`.

| Archivo | Qué hace | Por qué existe |
|---|---|---|
| `test/pacs008.test.ts` | Pruebas de parseo/validación de `pacs.008`: caso válido (campos esperados) y casos de error (`MISSING_AMOUNT`, `INVALID_CURRENCY`, `INVALID_AMOUNT`, `INVALID_UETR`, `XML_MALFORMED`) más la variante que lanza `XmlParseError`. | Fija el contrato de M1 para entradas: qué se acepta, qué se rechaza y con qué código. |
| `test/pacs002.test.ts` | Pruebas de `pacs.002`: parseo válido de un `ACSC` y rechazo de status desconocido (`INVALID_STATUS`). | Fija el contrato mínimo de M1 para reportes de estado. |
| `test/settlement.test.ts` | Pruebas de M2: derivación de clave de idempotencia (UETR y fallback `MsgId:EndToEndId`), settlement nuevo → `FINALIZED`, duplicado terminal sin re-ejecución, confirmación pendiente (`SUBMITTED`), reanudación de `SUBMITTED` sin re-submit, y revert → `REJECTED`. Usa un `ChainExecutor` fake y el store en memoria. | Protege los invariantes más críticos (idempotencia, no doble envío, manejo de finality/revert) sin depender de cadena. |
| `test/status-mapper.test.ts` | Pruebas de M3: mapeo de cada estado a `ACSP/PDNG/ACSC/RJCT`, reason ISO vs propietario, default seguro para rechazos sin motivo, flag `duplicate`, y validación de que el `pacs.002` emitido pasa `validatePacs002`. | Fija el contrato de SPEC §5/§6 y evita que un cambio de mapeo rompa el reporte de estado. |
| `test/cli.test.ts` | Pruebas del demo: flujo ACSC/PDNG/revert, rechazo `FF01` por `pacs.008` inválido, detección de duplicado entre transacciones, parsing de flags y output/exit code de `main()`. | Protege el demo punta a punta sin red ni procesos externos. |
| `test/fixtures/pacs008.valid.xml` | `pacs.008` válido (1 tx, USD 1000.00, UETR presente). | Caso feliz de referencia para M1. |
| `test/fixtures/pacs008.missing-amount.xml` | `pacs.008` sin `IntrBkSttlmAmt`. | Verifica `MISSING_AMOUNT`. |
| `test/fixtures/pacs008.invalid-currency.xml` | `pacs.008` con moneda inválida. | Verifica `INVALID_CURRENCY`. |
| `test/fixtures/pacs008.invalid-amount.xml` | `pacs.008` con monto no positivo. | Verifica `INVALID_AMOUNT`. |
| `test/fixtures/pacs008.invalid-uetr.xml` | `pacs.008` con UETR malformado. | Verifica `INVALID_UETR`. |
| `test/fixtures/pacs008.malformed.xml` | XML malformado. | Verifica `XML_MALFORMED` / `XmlParseError`. |
| `test/fixtures/pacs002.valid.xml` | `pacs.002` válido con status `ACSC`. | Caso feliz de referencia para M1. |
| `test/fixtures/pacs002.invalid-status.xml` | `pacs.002` con status desconocido. | Verifica `INVALID_STATUS`. |

### 4.5 Directorios generados / locales (no son fuente de verdad)

| Ruta | Qué es | Nota |
|---|---|---|
| `dist/` | Salida compilada de `tsc` (JS + `.d.ts` + sourcemaps). | Generado; se puede regenerar con `npm run build`. Está ignorado por git. |
| `node_modules/` | Dependencias instaladas. | Generado por `npm install`; ignorado. |
| `.codegraph/` | Índice local de CodeGraph (contiene `codegraph.db`). | Artefacto local de tooling/indexado; no es parte de la lógica del producto. |
| `.atl/` | Artefactos locales de tooling (ej. `skill-registry.md`). | Local/no versionado en el estado actual; no forma parte de la librería. |

## 5. Flujo de datos actual (lo que hoy funciona)

1. Un consumidor pasa un XML `pacs.008` a `parseAndValidatePacs008()`.
2. `src/xml.ts` valida que el XML esté bien formado y lo parsea a objeto (sin perder precisión de montos).
3. `src/pacs008.ts` extrae `groupHeader` + `transactions` y aplica validaciones; devuelve `{ ok, message, errors }`.
4. Si `ok`, el consumidor construye una `SettlementInstruction` con `buildInstruction(tx, header, recipientAddress)` (la dirección del beneficiario se resuelve fuera, según A2).
5. `executeSettlement()` aplica la máquina de estados contra un `SettlementStore` y un `ChainExecutor` inyectados, garantizando idempotencia y manejo de confirmación/finality.
6. (Pendiente M3) Traducir el `SettlementRecord` resultante a un `pacs.002` (`ACSP/PDNG/ACSC/RJCT`) con reason codes.

## 6. Supuestos y limitaciones conocidas (importantes)

- **A1:** la moneda del mensaje se trata como el activo liquidado (USDC); no hay FX.
- **A2:** la dirección del beneficiario no se deriva del XML; la provee un directorio/configuración externa.
- **A3:** la firma es externa (el motor no gestiona llaves/HSM).
- **A4:** la finalidad es configurable; antes de finality el estado no es `ACSC`.
- **A5:** settlement por transacción (no batch on-chain atómico).
- No hay adapter real a Base/EVM ni persistencia durable (solo interfaz + store en memoria).
- El mapeo a `pacs.002` existe (`src/status-mapper.ts`) pero emite el objeto tipado; la serialización a XML queda como pendiente (P3).
- Hay demo CLI sin red (`npm run demo`), pero no servicio HTTP ni `docker-compose`.
- `npm run lint` es placeholder.
- El repo no tenía commits previos en esta copia local al momento de integrar M2; la rama de trabajo para M2 es `feature/M2-init` (basada en `origin/main`).

## 7. Pendientes para seguir iterando (backlog sugerido)

Prioridad sugerida: primero cerrar el valor de punta a punta (M3) sobre la base M2, luego endurecer confiabilidad y operación.

### P0 — Completar el flujo punta a punta (M3) — ✅ completo
- [x] **Mapper de settlement → `pacs.002`**: `mapSettlementToPacs002()` traduce `SettlementRecord` (+ correlación original) a estados `ACSP/PDNG/ACSC/RJCT` según SPEC §5.
- [x] **Reason codes completos**: `FF01` en validación, ISO (`AM04`/`AC04`) o propietario + narrativa (`SETTLE22_*`) para el resto; default seguro para errores no mapeados; `DUPL` se expone como flag y devuelve el estado original.
- [x] **Caso DUPL explícito**: `Pacs002Mapping.duplicate` / `DemoResult.duplicate` sin rechazar la transacción.
- [x] **Demo ejecutable**: `npm run demo -- <pacs008.xml>` (CLI sin red). Servicio HTTP/`docker-compose` queda como alternativa futura.

### P1 — Robustez del motor y modelo de dominio
- [ ] **Persistencia durable del `SettlementStore`** (ej. SQLite/Postgres) con atomicidad/locking por clave para evitar doble ejecución en concurrencia/procesos.
- [x] **Retries con backoff** para errores transitorios de RPC en `confirm` (manteniendo la misma idempotency key; SPEC §8). `submit` no se reintenta automáticamente para evitar doble envío on-chain; queda pendiente una política explícita de reintento de `submit` a nivel de adapter.
- [ ] **Manejo de reorg**: re-evaluar confirmación antes de `FINALIZED` y reintentar bajo la misma clave.
- [ ] **Modelo de errores tipado** en settlement (no solo `RJCT` genérico): distinguir validación, fondos, dirección, revert, timeout, RPC (hoy existe `TransientChainError` para RPC).
- [ ] **Validar correspondencia monto/decimales** contra el activo (USDC = 6 decimales) y normalización de amount (parcial: ya se validan positividad y hasta 6 decimales; falta validar `currency` contra USDC y normalizar).
- [x] **Validar dirección EVM** (`recipientAddress`) antes de `submit`.
- [x] **Idempotencia compuesta robusta**: se rechazan claves vacías o ambiguas antes de tocar el store o la cadena.
- [ ] **Timestamps/clock inyectable** ya existe; añadir `createdAt` y conservar historial de transiciones (auditoría).

### P2 — Integración on-chain real
- [ ] **Adapter `ChainExecutor` para EVM/Base (USDC)**: `submit` = transferencia ERC-20, `confirm` = verificación de finality (confirmaciones configurables por chain/risk tier, A4).
- [ ] **Configuración de finality** (número de bloques / finality tag) y política por entorno.
- [ ] **Manejo de fees/gas** y observabilidad de tx (hash, nonce, reemplazos).

### P3 — Cobertura ISO 20022 y validación
- [ ] **Ampliar validaciones `pacs.008`**: coherencia `NbOfTxs` vs transacciones reales, `SttlmMtd`, `IntrBkSttlmDt`, monedas permitidas por configuración, longitud/charset de campos, múltiples `CdtTrfTxInf`.
- [ ] **Ampliar validaciones `pacs.002`**: consistencia de refs originales (`OrgnlEndToEndId/UETR/TxId`), reason codes estructurados, más estados.
- [ ] **Soportar versiones declaradas** (`pacs.008.001.xx` / `pacs.002.001.xx`) y rechazar explícitamente versiones no mapeadas (SPEC §3).
- [ ] **Generación de `pacs.002` XML** (serialización), no solo parseo.
- [ ] **Fixtures adicionales**: multi-tx, namespaces variados, campos opcionales, casos límite de amount/fecha.

### P4 — Calidad de ingeniería y DX
- [ ] **Linter + formatter** (ESLint/Biome/Prettier) y script `lint` real en CI.
- [ ] **CI** (GitHub Actions): install, build, test, (lint) en Node 20+.
- [ ] **Más tests**: concurrencia de idempotencia, fallas del store/executor, reintentos, property-based para amounts/ids.
- [ ] **Separar tipos de error de dominio** (códigos de validación vs códigos de razón `pacs.002`) para evitar acoplamiento semántico.
- [ ] **Documentación de API** (ejemplos M2, guía de integración, semántica de errores) y changelog.
- [ ] **Publicación de paquete** (versionado semántico, `exports` map, verificación de `dist/` y tipos).
- [ ] **Revisar versionado de dependencias/devDeps** (ej. `typescript` está en una versión muy adelantada en el lock; fijar una política estable).

### P5 — Seguridad y operación
- [ ] **Gestión de secretos/llaves fuera del código** (A3) y guía de integración con HSM/KMS.
- [ ] **Logging/observabilidad estructurada** (correlación por `MsgId`/`EndToEndId`/`UETR`/txHash) sin filtrar datos sensibles.
- [ ] **Límites de entrada** (tamaño máximo de XML, defensa ante payloads maliciosos/XXE; confirmar postura del parser).
- [ ] **Política de reporte de vulnerabilidades** reforzada (SECURITY.md) y revisión de dependencias.

## 8. Puntos de atención para quien continúe

- No romper la **idempotencia**: es el invariante más importante del motor.
- No confundir **confirmación** con **finalidad**: solo finality satisfecha => `ACSC`.
- Mantener `parseTagValue: false` (montos como string) y el manejo de namespaces/atributos en `xml.ts`.
- Cualquier cambio de mapeo/estado debe reflejarse en `docs/SPEC.md` y en tests/fixtures.
- Las reglas del repo piden código/comentarios/docs/commits en inglés (ver `CONTRIBUTING.md`); este documento de traspaso se entrega en español a pedido del equipo.
