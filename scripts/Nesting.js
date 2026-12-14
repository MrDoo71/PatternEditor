//(c) Copyright 2026 Jason Dore
//https://github.com/MrDoo71/PatternEditor

//Nests (arranges) the pieces of a pattern onto a strip of a given width, e.g. a roll of paper, using as little
//of its length as possible. Uses the sparrow nesting heuristic (lib/sparrow), running in a Web Worker.
//
//Two modes:
//  print: each piece in the layout is placed once, as drawn (a piece on the fold as the half that is drawn), e.g. to
//         print the pattern pieces onto a roll of paper.
//  material: the pieces as cut from the material: a piece on the fold (foldEdgeStart/End) unfolded into the whole
//         piece, a piece with includeMirror also as its mirror image (e.g. the RIGHT for a LEFT, labelled as such), and
//         each quantity times. 
//Pieces may be rotated to any angle, but are never mirrored except as above.
//
//Every piece must be included: if any piece can't be (e.g. its cutting line crosses itself, or it is too wide for
//the roll) then start() refuses, listing them in its error. Only for testing, allowMissingPieces: true lays out the rest.
//
//The layout is exactly the width of the roll, so set this to the printable width. With rulers (for printing), a
//strip along the top and left edges, within that width, is kept clear of pieces for them, so you can check that it
//has printed at 100%.
//
//Usage:
//  const nesting = new Nesting( pattern, { mode: "print", width: 914, separation: 3, tolerance: 0.5, seconds: 30, rulers: true } ); //lengths in mm
//  nesting.start( onProgress, onFinished, onError );  //onProgress( nesting ) each time a shorter layout is found
//  nesting.stop();  //optional, keeps the best layout found so far
//  const svg = nesting.layoutSVG();  //the pieces as drawn, so the pattern must have been drawn first

class Nesting {

    constructor( pattern, options )
    {
        this.pattern = pattern;
        this.options = Object.assign( { mode: "print", width: 914, separation: 3, tolerance: 0.5, seconds: 30, seed: 1, rulers: false, allowMissingPieces: false }, options ); //mm, s
        this.margin = this.options.rulers ? 12 : 0; //mm kept clear for the rulers along the top and left edges
        this.copies = [];   //what each item is, indexed by item id: { piece, kind: "asDrawn"|"mirror"|"unfolded", demand }
        this.skipped = [];  //pieces that can't be included: [ { piece, reason } ]
        this.best = undefined; //the shortest layout found so far, a jagua-rs ExtSPSolution (in mm)
        this.rendered = []; //SVG of each copy, made when first needed

        const material = this.options.mode === "material";
        const unitsPerMM = pattern.getPatternEquivalentOfMM(1);
        const tolerance = this.options.tolerance * unitsPerMM;
        const items = [];

        for( const p of pattern.layoutPieces() )
        {
            const problems = material ? p.layoutProblems() : p.checkCuttingOutline().problems;
            if ( problems.length )
            {
                this.skipped.push( { piece: p, reason: problems.map( q => q.message ).join(", ") } );
                continue;
            }

            const polygon = p.cuttingPolygon( tolerance );
            if (( ! polygon ) || ( polygon.length < 3 ))
            {
                this.skipped.push( { piece: p, reason: "No cutting line" } );
                continue;
            }

            //Pieces are drawn with y downwards, so this is a mirror image left to right. Reversed, so that it goes
            //round in the same direction as the original. 
            const mirrored = () => polygon.map( pt => [ -pt[0], pt[1] ] ).reverse();
            const demand = material ? Math.max( 1, Math.round( Number( p.data.quantity ) || 1 ) ) : 1;
            const copies = ! material              ? [ { kind: "asDrawn", polygon: polygon } ]
                         : p.isOnFold()            ? [ { kind: "unfolded", polygon: p.unfoldedPolygon( tolerance ) } ]
                         : p.data.includeMirror    ? [ { kind: "asDrawn", polygon: polygon }, { kind: "mirror", polygon: mirrored() } ]
                         :                           [ { kind: "asDrawn", polygon: polygon } ];

            //The narrowest the piece can be, at any angle, plus the gap to each edge of the roll.
            const needs = Math.max( ...copies.map( c => Nesting.minimumWidth( c.polygon ) ) ) / unitsPerMM + 2 * this.options.separation + this.margin;
            if ( needs > this.options.width )
            {
                this.skipped.push( { piece: p, reason: "Needs " + ( material ? "material" : "a roll" ) + " at least " + Math.ceil( needs ) + "mm wide" } );
                continue;
            }

            for ( const c of copies )
            {
                items.push( {
                    id: this.copies.length,
                    demand: demand,
                    orientation: { rotation: { mode: "continuous" } },
                    shape: { type: "simple_polygon", data: c.polygon.map( pt => [ pt[0] / unitsPerMM, pt[1] / unitsPerMM ] ) }
                } );
                this.copies.push( { piece: p, kind: c.kind, demand: demand } );
            }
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


    //How many pieces are to be placed.
    pieceCount()
    {
        return this.copies.reduce( ( n, c ) => n + c.demand, 0 );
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
        svg.setAttribute( "data-layout", this.options.mode );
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

        //Markers (e.g. grainline arrows) that the pieces refer to.
        const defs = this.copies[0]?.piece.svg?.node().ownerSVGElement?.querySelector( "defs" );
        if ( defs )
            svg.appendChild( defs.cloneNode( true ) );

        if ( this.options.rulers )
            drawRulers( pattern, width - margin, length - margin, d3.select( svg ), { x: margin, y: margin } );

        //The solver's strip runs left to right (x) with the roll width up (y). Turn it a quarter turn clockwise
        //(a rotation, not a reflection, so pieces aren't mirrored) so that it runs down the page, below and to 
        //the right of the rulers: (x,y) -> (width - y, margin + x).
        const strip = document.createElementNS( ns, "g" );
        strip.setAttribute( "class", "nested-pieces" );
        strip.setAttribute( "transform", "translate(" + width + "," + round( margin ) + ") rotate(90)" );
        svg.appendChild( strip );

        let count = 0;
        for ( const placed of this.best.layout.placed_items )
        {
            const t = placed.transformation;
            if (( ! this.copies[ placed.item_id ] ) || t.reflected )
                continue; //not expected; we don't allow reflection

            const g = this.render( placed.item_id ).cloneNode( true );
            Nesting.renameIds( g, "nested" + ( ++count ) + "-" ); //unique, even for several of the same piece
            g.setAttribute( "transform", "translate(" + round( t.translation[0] * unitsPerMM ) + "," + round( t.translation[1] * unitsPerMM ) + ") rotate(" + round( t.rotation ) + ")" );
            strip.appendChild( g );
        }

        return svg;
    }


    //The SVG of a copy of a piece, in its own coordinates (i.e. as the polygon given to the solver).
    render( id )
    {
        if ( this.rendered[ id ] )
            return this.rendered[ id ];

        const copy = this.copies[ id ];
        const piece = copy.piece;
        let g;

        if ( copy.kind === "mirror" )
        {
            g = Nesting.mirrorWithReadableText( piece.drawCopy( true ), "scale(-1,1)", p => [ -p[0], p[1] ] );
        }
        else
        {
            g = piece.svg.node().cloneNode( true );
            g.querySelectorAll( "g.outline-warning" ).forEach( w => w.remove() );
            g.removeAttribute( "transform" ); //the piece's mx/my

            if ( copy.kind === "unfolded" )
                g = Nesting.unfold( piece, g );
        }

        g.setAttribute( "class", "nested-piece " + copy.kind );
        this.rendered[ id ] = g;
        return g;
    }


    //The drawn piece plus its mirror image across its fold edge, as a single piece. The mirrored half keeps its text
    //along curves and lengths (readable), but not the labels or grainline, which are once for the whole piece on the
    //drawn half. The two cutting lines are replaced by the cutting line of the whole piece.
    static unfold( piece, half )
    {
        const ns = "http://www.w3.org/2000/svg";
        const g = document.createElementNS( ns, "g" );
        let other = half.cloneNode( true );
        other.querySelectorAll( "text.patternlabel, line.grainline" ).forEach( e => e.remove() );
        Nesting.renameIds( other, "fold-" );
        other = Nesting.mirrorWithReadableText( other, piece.foldTransform(), p => piece.reflectAcrossFold( p ) );

        const cuttingLineClass = piece.data.seamAllowance ? "seamallowance" : "seamline";
        const cuttingLine = half.querySelector( "path." + cuttingLineClass )?.cloneNode( false );
        if ( cuttingLine )
        {
            half.querySelectorAll( "path." + cuttingLineClass ).forEach( e => e.remove() );
            other.querySelectorAll( "path." + cuttingLineClass ).forEach( e => e.remove() );
            const outline = piece.unfoldedPolygon( piece.drawing.pattern.getPatternEquivalentOfMM(0.05) );
            cuttingLine.setAttribute( "d", "M" + outline.map( p => Math.round( p[0] * 1000 ) / 1000 + "," + Math.round( p[1] * 1000 ) / 1000 ).join(" L") + " Z" );
            cuttingLine.removeAttribute( "id" );
        }

        g.appendChild( half );
        g.appendChild( other );
        if ( cuttingLine )
            g.appendChild( cuttingLine );
        return g;
    }


    //Mirror a drawn piece, keeping its text readable rather than back to front.
    //  transform: the SVG transform of the mirror, e.g. "scale(-1,1)" for left to right
    //  reflect: the same mirror applied to a point [x,y]
    //  Text placed at a point (labels, lengths): flipped back about its own anchor, and aligned to the other end so
    //  that it stays within the mirrored piece.
    //  Text along a path (labels along seam lines): moved out of the mirror onto a mirrored copy of its path, reversed
    //  so that it still reads forwards and stays on the same side of the line.
    static mirrorWithReadableText( piece, transform, reflect )
    {
        const ns = "http://www.w3.org/2000/svg", xlink = "http://www.w3.org/1999/xlink";
        const g = document.createElementNS( ns, "g" );
        const upright = document.createElementNS( ns, "g" );
        piece.setAttribute( "transform", transform );
        g.appendChild( piece );
        g.appendChild( upright );

        for ( const text of [ ...piece.querySelectorAll( "text" ) ] )
        {
            const textPath = text.querySelector( "textPath" );
            if ( textPath )
            {
                const href = textPath.getAttributeNS( xlink, "href" ) || textPath.getAttribute( "href" );
                const guide = href && piece.querySelector( "[id='" + href.substring( 1 ).replace( /'/g, "\\'" ) + "']" );
                if ( ! guide )
                {
                    text.remove();
                    continue;
                }
                const mirroredGuide = guide.cloneNode( false );
                mirroredGuide.setAttribute( "id", guide.getAttribute( "id" ) + "-mirrored" );
                mirroredGuide.setAttribute( "d", Nesting.mirrorAndReversePath( guide.getAttribute( "d" ), reflect ) );
                textPath.setAttributeNS( xlink, "xlink:href", "#" + mirroredGuide.getAttribute( "id" ) );
                upright.appendChild( mirroredGuide );
                upright.appendChild( text );
            }
            else
            {
                const x = parseFloat( text.getAttribute( "x" ) ) || 0;
                text.setAttribute( "transform", ( text.getAttribute( "transform" ) || "" ) + " translate(" + x + ",0) scale(-1,1) translate(" + ( -x ) + ",0)" );
                const anchor = text.getAttribute( "text-anchor" );
                text.setAttribute( "text-anchor", anchor === "middle" ? "middle" : anchor === "end" ? "start" : "end" );
            }
        }
        return g;
    }


    //A path (absolute M, L and C, as used for labels along paths) mirrored (by reflect, see mirrorWithReadableText)
    //and reversed.
    static mirrorAndReversePath( d, reflect )
    {
        const segments = [];
        let current;
        for ( const c of OutlineCheck.parsePath( d ) )
        {
            if ( c.c === "M" )
                current = [ c.v[0], c.v[1] ];
            else if ( c.c === "L" )
            {
                segments.push( { from: current } );
                current = [ c.v[0], c.v[1] ];
            }
            else if ( c.c === "C" )
            {
                segments.push( { from: current, c1: [ c.v[0], c.v[1] ], c2: [ c.v[2], c.v[3] ] } );
                current = [ c.v[4], c.v[5] ];
            }
        }
        const xy = p => reflect( p ).join(",");
        let path = "M" + xy( current );
        for ( const s of segments.reverse() )
            path += s.c1 ? " C" + xy( s.c2 ) + " " + xy( s.c1 ) + " " + xy( s.from ) : " L" + xy( s.from );
        return path;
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
