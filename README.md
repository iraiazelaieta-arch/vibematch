# Vibematch

**Pincha delante de un público que siente tu mezcla.**

Vibematch es una cabina de DJ en el navegador. Conectas tu propia controladora y practicas delante de un **público virtual** que reacciona en tiempo real a cómo mezclas. No es otro software de DJ: es un simulador de bolos que te dice qué está sintiendo la pista.

## Qué lo hace diferente

| | Qué mide | Cómo reacciona la pista |
|---|---|---|
| **Beat match** | El desfase en milisegundos y la diferencia de tempo mientras suenan dos pistas | Si lo cuadras, la gente salta. Si los bombos galopan, salta el aviso de **tren descarrilado** y se te va el público. |
| **Vibe match** | Si la pista que entra encaja con la que suena: tonalidad (rueda Camelot), tempo y energía | Una mezcla armónica sube el hype. Un choque de tonos o un bajón de energía lo baja. |
| **La pista** | Energía del master, graves pisados, drops, silencios y saturación | La gente entra o se va, levanta las manos y vibra con los drops. |

Además:

- **Bolos con reloj**: bar de warm-up, club en prime time, rave en peak time y terraza al atardecer. Cada sala pide su rango de BPM y su curva de energía. Si revientas el bar a las 21:00, se vacía.
- **Informe del set** al terminar cada bolo:
  - estrellas, puntos y XP;
  - gráfica del hype;
  - nota de cada transición (beat, vibe, entrada en frase, bass swap…);
  - consejos personalizados para el próximo set.
- **Carrera**: subes de nivel, de *DJ de habitación* a *Leyenda de la pista*, y desbloqueas salas.
- **Biblioteca inteligente**: cada pista muestra su BPM, su tonalidad Camelot y su energía. Las que casan con lo que suena se marcan en verde.
- **Modo entrenamiento**: puedes ocultar el BPM, el medidor de fase y el SYNC para mezclar de oído. Incluye un reto de beatmatching con nota.

## Tu controladora, sin complicaciones

- **Plug & play**: al conectarla por USB, Vibematch reconoce el modelo y descarga su mapeo de la comunidad [Mixxx](https://github.com/mixxxdj/mixxx). Hay unos 140 modelos: Pioneer DDJ-400/FLX4/SB3, Numark Mixtrack, Hercules Inpulse, Traktor, Reloop, Denon…
- Si tu modelo no aparece, el **asistente** te pide que toques cada control uno a uno (unos 2 minutos). También puedes usar el MIDI Learn control a control.
- **Varias controladoras a la vez**: cada una guarda su propio mapeo.
- Puedes importar y exportar mapeos en JSON o en el formato `.midi.xml` de Mixxx.
- **Cascos por la controladora**: modo de 4 canales, con el master por las salidas 1-2 y la pre-escucha por las 3-4. Sin controladora tienes el modo "cascos divididos".
- Funciona en Chrome y Edge de escritorio. Safari no tiene Web MIDI.

## Música y cuenta

- **Continuar con Google**: con un clic eliges canciones de tu Google Drive. Tu progreso (XP, sets y mapeos MIDI) se guarda en una carpeta privada de la app dentro de tu Drive. Solo pedimos acceso a los archivos que eliges.
- **Archivos locales**: arrastra tus MP3, WAV o FLAC. No se suben a ningún sitio.
- **SoundCloud (opcional)**: solo aparece si configuras sus claves de API (ver más abajo).

## Ejecutar en local

```bash
npm install
npm run dev
```

## Desplegar en Vercel

1. En https://vercel.com/new importa este repositorio. Vercel detecta Vite solo.
2. Si quieres el login con Google, añade las variables de entorno de la sección siguiente y vuelve a desplegar.

## Configurar "Continuar con Google" (una sola vez, unos 5 minutos)

Los usuarios solo pulsan un botón. Tú, como dueño de la app, necesitas registrarla una vez en Google. Es gratis y no requiere aprobación previa.

1. Entra en https://console.cloud.google.com y crea un proyecto.
2. **APIs y servicios → Biblioteca**: activa **Google Drive API** y **Google Picker API**.
3. **Pantalla de consentimiento de OAuth**: elige "Externo", pon el nombre *Vibematch* y añade tu email.
   - Mientras esté en modo "Prueba", añade como usuarios de prueba a quien quieras que entre.
   - Cuando quieras abrirla al público, pulsa "Publicar".
4. **Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web**. En "Orígenes autorizados de JavaScript" añade:
   - `https://TU-PROYECTO.vercel.app`
   - `http://localhost:5173`
5. **Credenciales → Crear credenciales → Clave de API**. Restríngela a la Picker API y a tus dominios.
6. Copia estos valores en las variables de entorno de Vercel (o en `.env.local` si trabajas en local):

| Variable | Valor |
|---|---|
| `VITE_GOOGLE_CLIENT_ID` | El ID de cliente (`….apps.googleusercontent.com`) |
| `VITE_GOOGLE_API_KEY` | La clave de API |
| `VITE_GOOGLE_APP_ID` | El número de tu proyecto (Panel → "Número del proyecto") |

No hay ningún secreto: todo funciona en el navegador y no hace falta servidor ni base de datos.

## SoundCloud (opcional)

Requiere registrar una app en https://soundcloud.com/you/apps. SoundCloud a veces limita las altas nuevas.

Define estas variables en Vercel:

- `SOUNDCLOUD_CLIENT_ID`
- `SOUNDCLOUD_CLIENT_SECRET`
- `SOUNDCLOUD_REDIRECT_URI` = `https://TU-PROYECTO.vercel.app/api/auth/callback`

Para probarlo en local usa `vercel dev`.

## Estructura del código

```
src/crowd/       El público: motor de beat match / vibe match, salas (bolos) y niveles
src/audio/       Motor Web Audio: platos, mixer y análisis (BPM, rejilla, tonalidad, energía)
src/midi/        Web MIDI: MIDI Learn, autoconfiguración e importador de mapeos de Mixxx
src/google/      "Continuar con Google", Google Drive y guardado en la nube
src/components/  Interfaz en React (la pista, los platos, el mixer, la biblioteca, los paneles)
api/             Funciones de Vercel (solo para SoundCloud)
```

## Próximas ideas

- Público con "peticiones" (alguien pide un género) y momentos especiales, como la última canción de la noche.
- Key lock y sugerencias automáticas de la siguiente pista según el vibe match.
- Luces LED de la controladora sincronizadas con el hype.
- Modo batalla: dos DJs, la misma pista y gana quien llene más la sala.
