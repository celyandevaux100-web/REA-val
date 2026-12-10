export function createRooms({receive, conflict, notify}) {
  let id = '';
  let revision = 0;
  let stream;
  let sending = false;
  let pending = null;
  let latest = null;

  const path = room => './api/rooms/'+room;
  function detach() {
    stream?.close();
    stream = undefined;
    id = '';
    sending = false;
    pending = latest = null;
    const url = new URL(location.href);
    url.searchParams.delete('salon');
    if (url.href !== location.href) history.replaceState(null,'',url);
  }
  function accept(room) {
    if (room.revision <= revision) return;
    if (sending || pending) {
      latest = room;
      return;
    }
    revision = room.revision;
    receive(room.strategy);
  }
  async function connect(roomId, initial = null) {
    const room = initial ?? await fetch(path(roomId)).then(response => {
      if (!response.ok) throw new Error('Ce salon est indisponible.');
      return response.json();
    });
    detach();
    id = roomId;
    revision = room.revision;
    receive(room.strategy);
    const url = new URL(location.href);
    url.searchParams.set('salon',id);
    url.hash = '';
    history.replaceState(null,'',url);
    stream = new EventSource(path(id)+'/events');
    stream.onmessage = event => accept(JSON.parse(event.data));
  }
  async function flush() {
    if (sending || !pending || !id) return;
    sending = true;
    const sendingId = id;
    const state = pending;
    pending = null;
    try {
      const response = await fetch(path(sendingId),{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,strategy:state})
      });
      if (id !== sendingId) return;
      if (response.status === 409) {
        detach();
        conflict();
        return;
      }
      if (!response.ok) throw new Error('Échec de la synchronisation.');
      revision = (await response.json()).revision;
    } catch (error) {
      if (id === sendingId) {
        pending ??= state;
        notify(error.message+' La version locale est conservée.');
      }
      return;
    } finally {
      if (id === sendingId) sending = false;
    }
    if (pending) void flush();
    else if (latest) {
      const room = latest;
      latest = null;
      accept(room);
    }
  }

  return {
    connect,detach,
    joined: () => Boolean(id),
    update(strategy) {if (id) {pending = strategy; void flush();}},
    async share(strategy) {
      if (!id) {
        const res = await fetch('./api/rooms',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(strategy)
        });
        if (!res.ok) throw new Error('Le partage en direct est indisponible sur cet hébergement.');
        const room = await res.json();
        await connect(room.id,room);
      }
      return location.href;
    }
  };
}
