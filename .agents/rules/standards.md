# REGLAS DE ARQUITECTURA Y ESTÁNDARES — YAMP

Estas directivas son de cumplimiento OBLIGATORIO para todo cambio o refactorización en el proyecto:

## 1. 0 Acoplamiento (Zero Coupling)
- Los componentes visuales, hooks y lógica de negocio deben ser modulares, atómicos e independientes.
- Desacoplar la lógica de procesamiento de los componentes de interfaz (UI).


## 2. 0 Deuda Técnica (Zero Technical Debt)
- No introducir parches temporales, "hacks" o soluciones provisionales.
- Tipado estricto en TypeScript en cada función, prop e interfaz.
- Mantener cobertura de errores clara, validaciones de archivo y control de excepciones en frontend y backend.
- Eliminar código muerto o redundante en cada iteración.

## 3. 0 Hardcodeo (Zero Hardcoding)
- **ESTRICTAMENTE PROHIBIDO** escribir cadenas de texto o textos de UI directamente en los archivos `.tsx` o `.ts`.



## 5. Totalmente Escalable
- Diseñar pensando en procesamiento masivo de archivos sin degradación de rendimiento.


## 6. Tipografía Estricta: Peso Máximo 600 (font-semibold)
- **ESTRICTAMENTE PROHIBIDO** usar pesos de fuente mayores a 600 (`font-semibold`).
- Prohibido el uso de `font-bold` (700), `font-extrabold` (800) y `font-black` (900), así como valores intermedios superiores (ej. `650`).
- La negrita máxima en toda la aplicación es `600` (`font-semibold`) o inferior (`500`, `400`).
