export class Rules {
  constructor(net, ui){this.net=net;this.ui=ui;this.phase='lobby';this.remaining=0;this.role='spectator';this.isHost=false;this.players=[];this.roundOver=false;this.foundHold=0;this.winner=null;}
  configure(players,hostId,myId){this.players=players;this.isHost=hostId===myId;const copIndex=players.length>=2?players.length-1:-1;const myIndex=players.findIndex(p=>p.id===myId);this.role=myIndex===copIndex?'cop':'suspect';this.ui.setRole(this.role);this.ui.setPlayers(players,this.role);if(this.isHost&&this.phase==='lobby'&&players.length>=2)this.startPreparation();}
  startPreparation(){this.phase='prep';this.remaining=60;this.roundOver=false;this.ui.toast('Подозреваемые: спрячьте тело и уберите следы.');this.broadcast();}
  startSearch(){this.phase='search';this.remaining=180;this.ui.toast('Коп вошёл в дом. Найдите улики.');this.broadcast();}
  end(winner,reason){if(this.roundOver)return;this.roundOver=true;this.phase='ended';this.winner=winner;this.ui.end(winner,reason);this.broadcast();}
  update(dt,game){if(!this.isHost||this.roundOver||this.phase==='lobby')return;if(this.phase==='prep'||this.phase==='search'){this.remaining=Math.max(0,this.remaining-dt);if(this.phase==='prep'&&this.remaining===0)this.startSearch();else if(this.phase==='search'&&this.remaining===0)this.end('suspect','Коп не нашёл тело за отведённое время.');}
    if(this.phase==='search'&&this.players.length>=2){if(game.copHit&&game.copActive)this.foundHold+=dt;else this.foundHold=0;if(this.foundHold>=2)this.end('cop','Коп обнаружил тело.');}
    this.ui.setPhase(this.phase,this.remaining,this.foundHold/2);
  }
  broadcast(){this.net?.sendEvent({action:'round',phase:this.phase,remaining:this.remaining,winner:this.winner});}
  applyRemote(data){if(!data)return;this.phase=data.phase;this.remaining=data.remaining;this.winner=data.winner;this.roundOver=data.phase==='ended';if(this.roundOver)this.ui.end(data.winner,data.winner==='cop'?'Коп обнаружил тело.':'Тело не нашли.');}
}
