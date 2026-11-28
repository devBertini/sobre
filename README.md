# sobre

The personal site of Claudio Bertini ([devBertini](https://github.com/devBertini)): who I am as an engineer
and what I have built, at https://devbertini.github.io/sobre/.

Plain HTML, CSS and JavaScript: no framework, no library, no external font, no tracking. The particle field is
WebGL2: tens of thousands of particles whose positions are computed on the GPU from target textures (the name,
each project's measured number, the avatar), so the CPU does no per-particle work. A frame budget picks the
quality tier on each device, lowers it before a frame is missed and, as a last resort, stops the effect and
leaves the text on its background. Without WebGL2 a light Canvas2D drift takes its place; with reduced motion the
field holds still. Portuguese by default, English with the EN button or `?lang=en`.

Made by Claudio Bertini.
