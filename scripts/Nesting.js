//(c) Copyright 2026 Jason Dore
//https://github.com/MrDoo71/PatternEditor

//Nests (arranges) the pieces of a pattern onto a strip of a given width, e.g. a roll of paper, using as little
//of its length as possible. Uses the sparrow nesting heuristic (lib/sparrow), running in a Web Worker.
//
//Currently for printing: each piece in the layout is placed once, as drawn, and may be rotated to any angle.
//
//Every piece must be included: if any piece can't be (e.g. its cutting line crosses itself, or it is too wide for
//the roll) then start() refuses, listing them in its error. Only for testing, allowMissingPieces: true lays out the rest.
//
//The layout is exactly the width of the roll, so set this to the printable width. With rulers (for printing), a
//strip along the top and left edges, within that width, is kept clear of pieces for them, so you can check that it
//has printed at 100%.
//
//Usage:
//  const nesting = new Nesting( pattern, { width: 914, separation: 3, tolerance: 0.5, seconds: 30, rulers: true } ); //lengths in mm
//  nesting.start( onProgress, onFinished, onError );  //onProgress( nesting ) each time a shorter layout is found
//  nesting.stop();  //optional, keeps the best layout found so far
//  const svg = nesting.layoutSVG();  //the pieces as drawn, so the pattern must have been drawn first

class Nesting {

    constructor( pattern, options )
    {
        this.pattern = pattern;
        this.options = Object.assign( { width: 914, separation: 3, tolerance: 0.5, seconds: 30, seed: 1, rulers: false, allowMissingPieces: false }, options ); //mm, s
        this.margin = this.options.rulers ? 12 : 0; //mm kept clear for the rulers along the top and left edges
        this.pieces = [];   //indexed by item id
        this.skipped = [];  //pieces that can't be included: [ { piece, reason } ]
        this.best = undefined; //the shortest layout found so far, a jagua-rs ExtSPSolution (in mm)

        const unitsPerMM = pattern.getPatternEquivalentOfMM(1);
        const items = [];

        for( const p of pattern.layoutPieces() )
        {
            const check = p.checkCuttingOutline();
            if ( check.problems.length )
            {
                this.skipped.push( { piece: p, reason: check.problems.map( q => q.message ).join(", ") } );
                continue;
            }

            const polygon = p.cuttingPolygon( this.options.tolerance * unitsPerMM );
            if (( ! polygon ) || ( polygon.length < 3 ))
            {
                this.skipped.push( { piece: p, reason: "No cutting line" } );
                continue;
            }

            //The narrowest the piece can be, at any angle, plus the gap to each edge of the roll.
            const needs = Nesting.minimumWidth( polygon ) / unitsPerMM + 2 * this.options.separation + this.margin;
            if ( needs > this.options.width )
            {
                this.skipped.push( { piece: p, reason: "Needs a roll at least " + Math.ceil( needs ) + "mm wide" } );
                continue;
            }

            items.push( {
                id: this.pieces.length,
                demand: 1,
                orientation: { rotation: { mode: "continuous" } },
                shape: { type: "simple_polygon", data: polygon.map( pt => [ pt[0] / unitsPerMM, pt[1] / unitsPerMM ] ) }
            } );
            this.pieces.push( p );
        }

        //The strip extends to the right (x) and its height (y) is the roll width, less the space for the rulers.
        this.instance = {
            name: pattern.patternNumberAndName || "pattern",
            strip_height: this.options.width - this.margin,
            min_item_separation: this.options.separation,
            items: items
        };
    }


    start( onProgress, onFinished, onError )
    {
        this.stop();

        if (( this.skipped.length ) && ( ! this.options.allowMissingPieces ))
        {
            onError?.( "Every piece must be included, so first fix: " + this.skippedDescription() + "." );
            return;
        }

        if ( this.instance.items.length === 0 )
        {
            onError?.( "There are no pieces to nest." );
            return;
        }

        this.running = true;
        this.worker = new Worker( new URL( "../lib/sparrow/nest.worker.js", import.meta.url ), { type: "module" } );

        this.worker.onmessage = ( event ) => {
            const message = event.data;
            if ( message.type === "solution" )
            {
                if (( ! this.best ) || ( message.solution.strip_width <= this.best.strip_width ))
                {
                    this.best = message.solution;
                    this.elapsedMs = message.elapsedMs;
                    onProgress?.( this );
                }
            }
            else if ( message.type === "finished" )
            {
                this.stop();
                onFinished?.( this );
            }
            else if ( message.type === "error" )
            {
                this.stop();
                onError?.( message.message );
            }
        };

        this.worker.onerror = ( event ) => {
            event.preventDefault();
            this.stop();
            onError?.( event.message || "The nesting worker failed to start." );
        };

        this.worker.postMessage( { instance: this.instance, seconds: this.options.seconds, seed: this.options.seed } );
    }


    stop()
    {
        if ( this.worker )
            this.worker.terminate();
        this.worker = undefined;
        this.running = false;
    }


    //e.g. "back top middle (cutting line crosses itself), skirt back (needs a roll at least 613mm wide)"
    skippedDescription()
    {
        return this.skipped.map( s => s.piece.name + " (" + s.reason.charAt(0).toLowerCase() + s.reason.slice(1) + ")" ).join(", ");
    }


    //Length of roll used, in mm, including the space for the ruler.
    length()
    {
        return this.best ? this.margin + this.best.strip_width : undefined;
    }


    //Proportion of the used area covered by pieces, 0-1.
    density()
    {
        return this.best?.density;
    }


    //An SVG element of the best layout, life size, using the pieces as currently drawn (labels, notches etc.)
    //Portrait: the roll width across the page, and its length down the page.
    layoutSVG()
    {
        if ( ! this.best )
            return;

        const pattern = this.pattern;
        const unitsPerMM = pattern.getPatternEquivalentOfMM(1);
        const svgUnits = pattern.units === "inch" ? "in" : pattern.units;
        const round = function(n) { return Math.round( n * 1000 ) / 1000; };
        const margin = this.margin * unitsPerMM;
        const length = round( this.length() * unitsPerMM );
        const width = round( this.options.width * unitsPerMM );
        const ns = "http://www.w3.org/2000/svg";

        //Portrait, as the roll feeds through the printer: exactly the width of the roll, so that it prints at 100%,
        //and as long as needed.
        const svg = document.createElementNS( ns, "svg" );
        svg.setAttribute( "class", "pattern-drawing nested " + pattern.units );
        svg.setAttribute( "viewBox", "0 0 " + width + " " + length );
        svg.setAttribute( "width", width + svgUnits );
        svg.setAttribute( "height", length + svgUnits );

        //Where to cut the roll.
        const end = document.createElementNS( ns, "path" );
        end.setAttribute( "d", "M0," + length + " H" + width );
        end.setAttribute( "fill", "none" );
        end.setAttribute( "stroke", "#808080" );
        end.setAttribute( "stroke-width", round( 1 * unitsPerMM ) );
        end.setAttribute( "stroke-dasharray", round( 5 * unitsPerMM ) + "," + round( 5 * unitsPerMM ) );
        svg.appendChild( end );

        if ( this.options.rulers )
            drawRulers( pattern, width - margin, length - margin, d3.select( svg ), { x: margin, y: margin } );

        //The solver's strip runs left to right (x) with the roll width up (y). Turn it a quarter turn clockwise
        //(a rotation, not a reflection, so pieces aren't mirrored) so that it runs down the page, below and to 
        //the right of the rulers: (x,y) -> (width - y, margin + x).
        const strip = document.createElementNS( ns, "g" );
        strip.setAttribute( "class", "nested-pieces" );
        strip.setAttribute( "transform", "translate(" + width + "," + round( margin ) + ") rotate(90)" );
        svg.appendChild( strip );

        for ( const placed of this.best.layout.placed_items )
        {
            const piece = this.pieces[ placed.item_id ];
            const t = placed.transformation;
            if (( ! piece?.svg ) || t.reflected )
                continue; //not expected; we don't allow reflection

            const g = piece.svg.node().cloneNode( true );
            g.querySelectorAll( "g.outline-warning" ).forEach( w => w.remove() );
            Nesting.renameIds( g, "nested-" );
            g.setAttribute( "transform", "translate(" + round( t.translation[0] * unitsPerMM ) + "," + round( t.translation[1] * unitsPerMM ) + ") rotate(" + round( t.rotation ) + ")" );
            strip.appendChild( g );
        }

        return svg;
    }


    //The smallest width of a polygon over all rotations (to within half a degree).
    static minimumWidth( polygon )
    {
        let min = Infinity;
        for ( let a = 0; a < 180; a += 0.5 )
        {
            const r = a * Math.PI / 180, s = Math.sin( r ), c = Math.cos( r );
            let lo = Infinity, hi = -Infinity;
            for ( const p of polygon )
            {
                const y = p[0] * s + p[1] * c;
                lo = Math.min( lo, y );
                hi = Math.max( hi, y );
            }
            min = Math.min( min, hi - lo );
        }
        return min;
    }


    //Prefix the ids in a cloned piece, and references to them (e.g. labels along a path), so they don't clash
    //with the original piece if both are in the same page.
    static renameIds( g, prefix )
    {
        const all = [ g, ...g.querySelectorAll( "*" ) ];
        for ( const e of all )
            if ( e.hasAttribute( "id" ) )
                e.setAttribute( "id", prefix + e.getAttribute( "id" ) );

        for ( const e of all )
            for ( const ns of [ null, "http://www.w3.org/1999/xlink" ] ) //href and xlink:href
            {
                const v = e.getAttributeNS( ns, "href" );
                if ( v && v.startsWith( "#" ) )
                    e.setAttributeNS( ns, ns ? "xlink:href" : "href", "#" + prefix + v.substring( 1 ) );
            }
    }


    //The layout as an SVG file.
    layoutSVGString()
    {
        const svg = this.layoutSVG();
        if ( ! svg )
            return;
        return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\r\n" + new XMLSerializer().serializeToString( svg );
    }
}
