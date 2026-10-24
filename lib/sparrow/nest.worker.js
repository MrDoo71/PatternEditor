//(c) Copyright 2026 Jason Dore
//https://github.com/MrDoo71/PatternEditor

//Runs the sparrow nesting heuristic (WebAssembly) off the main thread, as run() blocks until it finishes.
//Post { instance, seconds, seed } to start. Messages back are the solver's messages ("phase", "solution",
//"finished") or { type: "error", message }. To stop early, terminate this worker.

import init, { run } from './sparrow_web.js';

self.onmessage = async function( event ) {
    const request = event.data;
    try {
        await init(); //loads sparrow_web_bg.wasm from alongside sparrow_web.js
        run( JSON.stringify( request.instance ), request.seconds, request.seed ?? 1, function( message ) {
            self.postMessage( JSON.parse( message ) );
        } );
    } catch ( e ) {
        self.postMessage( { type: "error", message: e?.message ?? String( e ) } );
    }
};
