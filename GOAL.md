# Objetivo de RTVCPlay TV

Completar la ficha de títulos y la experiencia de reproducción, y validar la app con el control remoto del Android TV de pruebas.

- [x] Guardar Me gusta y No me gusta por título.
- [x] Abrir la ficha de actores y directores con biografía y fuentes disponibles.
- [x] Mostrar las puntuaciones de Rotten Tomatoes cuando haya una coincidencia verificable.
- [x] Mostrar fichas por fuente y permitir expandir sinopsis y biografías.
- [x] Seleccionar y desactivar subtítulos en el reproductor.
- [x] Mostrar arte del título y un indicador durante la carga de video.
- [x] Instalar y probar el APK en el televisor de pruebas.

## Validación

- RTVCPlay TV 2.12.0, versión de compilación 19, instalada en el Android TV de pruebas con el APK firmado de distribución.
- En *El abrazo de la serpiente* se probaron ambas reacciones, las pestañas, la expansión de la sinopsis, la ficha de Ciro Guerra y la transición desde la pantalla de carga con arte hasta el video. Rotten Tomatoes devolvió 97 % de crítica y 85 % de público.
- En [BipBop de Apple](https://developer.apple.com/streaming/examples/) se activó la pista HLS en español, se verificó el texto sobre el video y se volvió a desactivar. La disponibilidad de subtítulos depende de las pistas que publique cada video.

- En 2.12.1 (compilación 20), se verificaron con el D-pad los iconos de pulgar, el cambio de reacción, la navegación entre fuentes y reparto, y la recuperación del foco al volver de una ficha de persona. En *Los puros criollos* se confirmó que el foco se conserva al seleccionar una temporada y que regresa a esa misma temporada al subir desde un capítulo.
- En 2.12.2 (compilación 21), se verificó en el televisor de pruebas que Buscar se resalta en blanco al recibir el foco del control, permanece marcado en azul al pasar al teclado y recupera el foco al volver al menú.
- En 2.13.0 (compilación 22), se comprobó en el televisor de pruebas el año durante la reproducción, la sinopsis al pausar, el reinicio a 00:00 y el cambio de temporada desde Capítulos. Una pulsación de Atrás en el tráiler devolvió la película al mismo punto y en pausa.
- En 2.14.1 (compilación 24), el avance llena la pantalla de la ficha y los capítulos se exploran por temporada con miniaturas y un indicador del episodio en curso. En el televisor de pruebas se verificó el avance automático de *Los Puros Criollos*, el botón Ver tráiler, el regreso a la ficha con el avance activo y el retorno del explorador a la pausa.
- En 2.14.4 (compilación 27), instalada en el televisor de pruebas, se verificó que la ficha de *Los Puros Criollos* recupera su imagen al acabar el avance, que *Arepa* oculta el control de subtítulos porque el flujo no anuncia pistas y que el D-pad permite cambiar entre ambas reacciones. Con el flujo de prueba HLS de Apple se activó y desactivó la pista WebVTT en español y se comprobó el texto por encima de los controles.
- En 2.15.0 (compilación 29), la ficha incluye Ver más información, un lector de TV con pestañas de fuentes, arte y navegación por secciones. En el televisor de pruebas se comprobó el contexto atribuido a Señal Colombia y Señal Memoria para *Los Puros Criollos*, el artículo de Wikipedia de *El abrazo de la serpiente*, los saltos por secciones, el desplazamiento y el retorno al botón original con Atrás.
- En 2.16.0 (compilación 30), ambas filas de ranking y los contadores de reacciones usan Supabase. En el TV el televisor de pruebas se comprobó que una reproducción real entra en ambos períodos y que el voto cambia de contador sin aumentar el total de esta instalación. Se verificaron en PostgreSQL la deduplicación de vistas, el retiro del voto y la limpieza programada. Las dos migraciones figuran como aplicadas en Supabase.
