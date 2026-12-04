import * as Phaser from 'phaser';
import { AUTO, Game } from 'phaser';
const config: Phaser.Types.Core.GameConfig = {
  type: AUTO,
  parent:'game',
  backgroundColor:'#028af8',
  scale:{
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width:1024,
    height:768
  },
  scene:[]
};

const StartGame = (parent: string) => {
  return new Game({ ...config, parent });
}

document.addEventListener('DOMContentLoaded',() => {
  StartGame('game');
});