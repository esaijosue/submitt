# REGLA ABSOLUTA: PROHIBIDO USAR SCRIPTS

## NUNCA, JAMAS, BAJO NINGUNA CIRCUNSTANCIA:

1. **NO crear archivos .js, .sh, .ps1, .mjs ni ningun script** para modificar el codigo fuente del proyecto.
2. **NO usar run_command con bash -c, node -e, sed, awk, perl** ni ningun otro comando que altere archivos del proyecto.
3. **NO usar echo, cat >, tee, heredocs** ni ninguna redireccion de shell para escribir o modificar archivos del proyecto.

## LO QUE SI DEBES HACER:

- Usar **unicamente** las herramientas nativas del editor: replace_file_content, multi_replace_file_content, write_to_file.
- Si esas herramientas dan Permission denied, **DETENERTE INMEDIATAMENTE** y avisar al usuario. **NO buscar alternativas con scripts.**
- Antes de cada edicion, **leer el archivo completo** para entender el contexto.
- Despues de cada edicion, **verificar visualmente** el resultado (nunca asumir que quedo bien).

## CONSECUENCIA:

Si un agente usa scripts para editar este proyecto, destruira la codificacion UTF-8, rompera la sintaxis y causara danos graves. Esto ya ocurrio y costo horas de trabajo perdido.

## REGLA DE ORO:

**Si no puedes editar con las herramientas nativas del editor, NO EDITES. Pregunta al usuario.**
