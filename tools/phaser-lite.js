// A smaller Phaser for the game's page, used in place of `import Phaser from 'phaser'` by the production build (see vite.config.ts).
//
// The full Phaser bundle also carries physics engines, tilemaps, particles, video and more, none of which the game uses: its HUD
// only needs text, rectangles, circles, graphics and containers, plus scenes, tweens, timers, input, scaling and camera effects.
// This starts from Phaser's own "core" entry and adds the few shape and container game objects (and their factories, which is
// what makes `this.add.rectangle(...)` and friends work). TypeScript still takes its types from the real 'phaser' package.
import Phaser from 'phaser/src/phaser-core.js';
import Container from 'phaser/src/gameobjects/container/Container.js';
import 'phaser/src/gameobjects/container/ContainerFactory.js';
import Rectangle from 'phaser/src/gameobjects/shape/rectangle/Rectangle.js';
import 'phaser/src/gameobjects/shape/rectangle/RectangleFactory.js';
import Arc from 'phaser/src/gameobjects/shape/arc/Arc.js';
import 'phaser/src/gameobjects/shape/arc/ArcFactory.js';
import Distance from 'phaser/src/math/distance/index.js';

Phaser.GameObjects.Container = Container;
Phaser.GameObjects.Rectangle = Rectangle;
Phaser.GameObjects.Arc = Arc;
Phaser.Math.Distance = Distance;

export default Phaser;
