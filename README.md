# 🎧 Pintxa: cabina de práctica de DJ en el navegador

Pintxa es una web app para mejorar como DJ. Sirve para:

- **Mezclar tu música de SoundCloud**: tus "Me gusta", tus playlists y el buscador. También acepta **archivos locales** (MP3, WAV, FLAC…), que no se suben a ningún sitio.
- **Usar tu controladora MIDI**, sea cual sea:
  - **MIDI Learn**: pulsas "Aprender", mueves el control y queda asignado.
  - **Importar mapeos de Mixxx** (`.midi.xml`). Mixxx tiene mapeos para cientos de controladoras (Pioneer DDJ, Numark, Hercules, Denon, Reloop, Traktor…).
  - Exportar e importar tus mapeos en JSON.
- **Sacar los cascos por la controladora**: modo de 4 canales (master por las salidas 1-2 y cue por las 3-4). Sin controladora puedes usar el modo "cascos divididos".
- **Entrenar de verdad**:
  - Medidor de fase en milisegundos entre los dos platos.
  - Ocultar BPM, ocultar el medidor y desactivar SYNC para mezclar de oído.
  - **Reto de beatmatching**: desajusta el plato B y tú lo cuadras a oído. Luego te dice tu error de tempo y de fase.
  - Estadísticas de la sesión: % del tiempo en fase, desfase medio y número de transiciones.
  - **Grabación** de tu mezcla para escucharla después.
- **Funciones de cabina**: detección automática de BPM y de la rejilla de beats, formas de onda de 3 bandas apiladas, SYNC, CUE estilo CDJ, 4 hot cues, auto-loops, beat jump, pitch bend, jog, EQ de 3 bandas con kill, filtro, gain, crossfader con curva, vúmetros y limitador en el master.

## Ejecutar en local

```bash
npm install
npm run dev
```

Abre http://localhost:5173. Así funciona todo menos SoundCloud, porque SoundCloud necesita las funciones de `/api`.

Para probar también SoundCloud en local, usa la CLI de Vercel:

```bash
npm i -g vercel
vercel dev
```

Con `vercel dev` la app se abre en http://localhost:3000.

## Desplegar en Vercel

1. Sube este proyecto a un repositorio de GitHub.
2. En https://vercel.com/new importa el repositorio. Vercel detecta Vite solo.
3. Configura SoundCloud (sección siguiente) y añade las variables de entorno en **Settings → Environment Variables**.
4. Vuelve a desplegar.

## Conectar SoundCloud

1. Registra una app en https://soundcloud.com/you/apps. SoundCloud a veces limita o revisa las altas nuevas.
2. Como **Redirect URI** pon `https://TU-PROYECTO.vercel.app/api/auth/callback`. Para `vercel dev` en local añade también `http://localhost:3000/api/auth/callback`.
3. En Vercel, o en `.env.local` si trabajas en local, define estas variables (tienes una plantilla en `.env.example`):

| Variable | Valor |
| --- | --- |
| `SOUNDCLOUD_CLIENT_ID` | Client ID de tu app |
| `SOUNDCLOUD_CLIENT_SECRET` | Client secret |
| `SOUNDCLOUD_REDIRECT_URI` | La misma URL que pusiste en SoundCloud |

Cómo funciona el login:

- Usa OAuth 2.1 con PKCE.
- Los tokens se guardan en cookies `httpOnly`, y el secreto nunca llega al navegador.
- El audio se descarga entero para poder analizarlo (BPM y rejilla) y para que los cues y loops sean exactos.

Limitaciones de SoundCloud:

- Las pistas Go+ solo ofrecen un fragmento de 30 s.
- Algunas pistas no se pueden reproducir desde la API, y las que tienen DRM no se pueden mezclar.
- Debes cumplir los [términos de la API de SoundCloud](https://developers.soundcloud.com/docs/api/terms-of-use).

## Navegadores y controladoras

- **Chrome o Edge de escritorio** son los recomendados: tienen Web MIDI, permiten elegir la salida de audio y soportan audio de 4 canales.
- Firefox tiene Web MIDI, pero no deja elegir la salida de audio.
- Safari no tiene Web MIDI. La app funciona, pero solo con ratón y teclado.
- Las controladoras que funcionan solo con HID (algunas Traktor Kontrol) necesitan estar en modo MIDI.

## Atajos de teclado

| | Plato A | Plato B |
|---|---|---|
| Play | Q | P |
| Cue | W | O |
| Sync | E | I |
| Hot cues | 1-4 | 7-0 |
| Nudge | A / S | K / L |
| Tempo fino | Z / X | N / M |
| Loop 4 | R | U |

El crossfader se mueve con ← y →, y ↓ lo deja en el centro.

## Estructura del código

```
api/             Funciones serverless de Vercel (OAuth y proxy de la API de SoundCloud)
src/audio/       Motor Web Audio: platos, mixer, análisis de BPM y carga de audio (incluye HLS)
src/midi/        Web MIDI: acciones, MIDI Learn e importador de mapeos de Mixxx
src/components/  Interfaz en React
src/controller.ts  Todas las acciones de la cabina (las usan la UI, el teclado y el MIDI)
src/training.ts    Medición de fase, retos y estadísticas
```

## Ideas para las próximas versiones

- Key lock (mantener el tono al cambiar el tempo) y detección de tonalidad para mezcla armónica.
- Feedback de LEDs hacia la controladora (MIDI out).
- Modo vinilo y scratch con el jog.
- 4 platos y efectos (eco, reverb, flanger).
- Guardar el análisis, los cues y la biblioteca local en IndexedDB.
- Lecciones guiadas: estructura de frases, mezcla con EQ, cortes y drops.
