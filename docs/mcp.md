# MCP de LUFA

Servidor de sólo lectura para consultar torneos, partidos, posiciones, equipos,
jugadores y estadísticas desde un asistente (Claude, Claude Code, ChatGPT o VS Code).

## Direcciones

| Entorno | URL del MCP | Inicio de sesión |
| --- | --- | --- |
| Testing | `https://testing-lufa-api.vercel.app/api/mcp` | `https://test-lufa.vercel.app` |
| Producción | `https://api.lufa.com.uy/api/mcp` | `https://lufa.com.uy` |
| Local | `http://localhost:3001/api/mcp` | `http://localhost:3003` |

## Quién puede conectarse

Cuentas LUFA activas con rol `admin`, `redes` o `entrenador_juveniles`. El rol se
revisa en cada uso: si se quita, el asistente pierde el acceso enseguida.

Lo que se consulta también queda en el proveedor del asistente, incluidos los
nombres de los jugadores.

## Cómo conectarlo

**Claude (web o escritorio):** en <https://claude.ai/customize/connectors>, **+ Add →
Add custom connector**, pegar la URL y dejar OAuth con el cliente de Claude (CIMD).
En planes Team y Enterprise primero lo agrega un Owner de la organización.

**Claude Code:** ejecutar el comando y después iniciar sesión con `/mcp`.

```bash
claude mcp add --transport http lufa https://api.lufa.com.uy/api/mcp
```

**ChatGPT (web):** en <https://chatgpt.com/plugins>, **+ → Add custom MCP server**,
con OAuth y CIMD. La disponibilidad depende del plan.

Para cortar el acceso: **Mi ID Digital → Aplicaciones conectadas → Desconectar**.
Una conexión sin uso vence a los 30 días.

## Herramientas

| Herramienta | Qué responde |
| --- | --- |
| `listar_torneos` | Torneos con fechas y avance |
| `ver_torneo` | Divisiones, equipos, eliminatorias y posiciones finales |
| `listar_partidos` | Fixture y resultados, en hora de Uruguay |
| `ver_partido` | Resultado por período y jugadas |
| `tabla_posiciones` | Posiciones por división o por grupo |
| `ver_equipo` | Plantel, balance y partidos de un equipo |
| `buscar_jugadores` | Equipos, número y posición de un jugador |
| `consultar_estadisticas` | Rankings y totales a partir de las jugadas registradas |

Las respuestas incluyen `avisos` cuando los datos están incompletos. Dos casos que
conviene conocer:

- **Partidos sin cerrar:** igual que en el sitio, un partido "en juego" ya suma en la
  tabla y en las estadísticas (las tablas por grupo y `ver_equipo` sólo cuentan los
  finalizados). Si quedó abierto por error, hay que cerrarlo o
  corregir su estado desde el panel.
- **Partidos sin jugadas:** tener resultado no implica que se haya registrado quién
  anotó. Que falten jugadas no significa cero.

Nunca salen datos de contacto, nacimiento, salud, entrenadores, jueces ni notas. Los
esquemas de salida (`apps/api/src/mcp/schemas.ts`) son estrictos: un campo no
declarado hace fallar la respuesta en vez de filtrarse.

## Operación

- **Variables (proyecto API):** `MCP_RESOURCE_URL` y `LUFA_PUBLIC_APP_URL`, ambas con
  `https`. Si falta alguna, el MCP responde 503 y el resto de la API no se ve
  afectado. Quitar `MCP_RESOURCE_URL` y volver a desplegar es la forma de apagarlo.
  Si cambia su valor, todas las personas tienen que volver a conectarse.
- **Límite:** 60 consultas por minuto por persona.
- **Registro:** `mcp_tool_calls` guarda quién usó qué herramienta y cuándo, sin
  parámetros ni respuestas, durante 90 días.
- **Aplicaciones permitidas:** lista fija en
  `packages/identity-institutional/src/mcpClients.ts`. No hay registro automático.

Para comprobar un entorno sin iniciar sesión:

```bash
curl https://testing-lufa-api.vercel.app/api/oauth/metadata
```

Debe responder 200 con `issuer` igual a la dirección de inicio de sesión. `/api/mcp`
sin token debe responder 401.

## Pruebas

```bash
npm test --workspace @lufa/api -- src/mcp
```
