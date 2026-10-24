//(c) Copyright 2026 Jason Dore
//https://github.com/MrDoo71/PatternEditor

//Checks that a cutting outline is a simple polygon, i.e. that once its curves are flattened into short
//straight lines it doesn't touch, cross or double back on itself. Nesting tools (e.g. sparrow) reject such outlines.
//The checks mirror those done by sparrow studio when it imports an SVG.

class OutlineCheck {

    //d - an SVG path using only absolute M, L, C and Z, as produced by Piece.svgPath()
    //tolerance - max distance between a curve and the straight lines that replace it, in pattern units
    //clusterDistance - problems closer than this (in pattern units) are reported once
    //Returns { vertices: n, problems: [ { message, at: {x,y} } ] }
    static check( d, tolerance, clusterDistance )
    {
        const problems = [];
        const commands = OutlineCheck.parsePath( d );

        if ( ( commands.length === 0 ) || ( commands[0].c !== "M" ) || ( commands.filter( c => c.c === "M" ).length !== 1 ) )
            problems.push( { message: "Cutting line is not a single path" } );

        if ( ( commands.length === 0 ) || ( commands[ commands.length-1 ].c !== "Z" ) )
            problems.push( { message: "Cutting line is not closed" } );

        const ring = OutlineCheck.flatten( commands, tolerance );

        const n = ring.length;
        const orient = OutlineCheck.orient;

        for ( let i = 0; i < n; i++ )
        {
            const a = ring[ ( i + n - 1 ) % n ], b = ring[i], c = ring[ ( i + 1 ) % n ];
            if (( orient( a, b, c ) === 0 ) && ( ( b[0] - a[0] ) * ( c[0] - b[0] ) + ( b[1] - a[1] ) * ( c[1] - b[1] ) < 0 ))
                problems.push( { message: "Cutting line doubles back on itself", at: { x: b[0], y: b[1] } } );
        }

        for ( let i = 0; i < n; i++ )
            for ( let j = i + 1; j < n; j++ )
            {
                if (( j === i + 1 ) || (( i === 0 ) && ( j === n - 1 )))
                    continue; //adjacent edges share a point

                if ( OutlineCheck.segmentsIntersect( ring[i], ring[ ( i + 1 ) % n ], ring[j], ring[ ( j + 1 ) % n ] ) )
                    problems.push( { message: "Cutting line crosses itself", at: { x: ring[i][0], y: ring[i][1] } } );
            }

        return { vertices: n, problems: OutlineCheck.cluster( problems, clusterDistance ) };
    }


    //Replace the curves with straight lines, within tolerance. Returns an array of [x,y] with no repeated points
    //and without the closing point. 
    //path - an SVG path string (absolute M, L, C, Z), or the result of parsePath()
    static flatten( path, tolerance )
    {
        const commands = typeof path === "string" ? OutlineCheck.parsePath( path ) : path;
        let ring = [];
        let current;
        for ( const c of commands )
        {
            if (( c.c === "M" ) || ( c.c === "L" ))
            {
                current = [ c.v[0], c.v[1] ];
                ring.push( current );
            }
            else if ( c.c === "C" )
            {
                OutlineCheck.flattenBezier( [ current, [ c.v[0], c.v[1] ], [ c.v[2], c.v[3] ], [ c.v[4], c.v[5] ] ], tolerance, ring );
                current = [ c.v[4], c.v[5] ];
            }
        }

        //Remove repeated points, including the closing point if it repeats the first. 
        ring = ring.filter( ( p, i ) => ( i === 0 ) || ( p[0] !== ring[i-1][0] ) || ( p[1] !== ring[i-1][1] ) );
        if (( ring.length > 1 ) && ( ring[0][0] === ring[ ring.length-1 ][0] ) && ( ring[0][1] === ring[ ring.length-1 ][1] ))
            ring.pop();

        return ring;
    }


    static parsePath( d )
    {
        const tokens = d ? d.match( /[MLCZ]|-?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi ) : [];
        const commands = [];
        let i = 0;
        while ( i < tokens.length )
        {
            const c = tokens[i++];
            const n = { M: 2, L: 2, C: 6, Z: 0 }[ c ];
            if ( n === undefined )
                throw new Error( "Unexpected path command " + c );
            commands.push( { c: c, v: tokens.slice( i, i + n ).map( Number ) } );
            i += n;
        }
        return commands;
    }


    //Recursive subdivision (de Casteljau) until each control point is within tolerance of the chord.
    static flattenBezier( points, tolerance, ring, depth )
    {
        depth = depth ?? 0;
        const first = points[0], last = points[ points.length-1 ];

        if (   ( depth > 32 )
            || ( points.slice( 1, -1 ).every( p => OutlineCheck.pointSegmentDistance( p, first, last ) <= tolerance ) ) )
        {
            ring.push( last );
            return;
        }

        const left = [ first ], right = [ last ];
        let row = points;
        while ( row.length > 1 )
        {
            row = row.slice( 1 ).map( ( p, i ) => [ ( p[0] + row[i][0] ) / 2, ( p[1] + row[i][1] ) / 2 ] );
            left.push( row[0] );
            right.unshift( row[ row.length-1 ] );
        }
        OutlineCheck.flattenBezier( left, tolerance, ring, depth + 1 );
        OutlineCheck.flattenBezier( right, tolerance, ring, depth + 1 );
    }


    static pointSegmentDistance( p, a, b )
    {
        const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
        const t = l === 0 ? 0 : Math.max( 0, Math.min( 1, ( ( p[0] - a[0] ) * dx + ( p[1] - a[1] ) * dy ) / l ) );
        return Math.hypot( p[0] - a[0] - t * dx, p[1] - a[1] - t * dy );
    }


    static orient( a, b, c )
    {
        return ( b[0] - a[0] ) * ( c[1] - a[1] ) - ( b[1] - a[1] ) * ( c[0] - a[0] );
    }


    static onSegment( a, b, p )
    {
        return ( OutlineCheck.orient( a, b, p ) === 0 )
            && ( p[0] >= Math.min( a[0], b[0] ) ) && ( p[0] <= Math.max( a[0], b[0] ) )
            && ( p[1] >= Math.min( a[1], b[1] ) ) && ( p[1] <= Math.max( a[1], b[1] ) );
    }


    //True if the segments touch or cross.
    static segmentsIntersect( a, b, c, d )
    {
        if (   ( Math.max( a[0], b[0] ) < Math.min( c[0], d[0] ) ) || ( Math.max( c[0], d[0] ) < Math.min( a[0], b[0] ) )
            || ( Math.max( a[1], b[1] ) < Math.min( c[1], d[1] ) ) || ( Math.max( c[1], d[1] ) < Math.min( a[1], b[1] ) ) )
            return false;

        const orient = OutlineCheck.orient;
        const onSegment = OutlineCheck.onSegment;
        const x = orient( a, b, c ), y = orient( a, b, d ), z = orient( c, d, a ), w = orient( c, d, b );

        return (    ( Math.sign( x ) !== Math.sign( y ) ) && ( x !== 0 ) && ( y !== 0 )
                 && ( Math.sign( z ) !== Math.sign( w ) ) && ( z !== 0 ) && ( w !== 0 ) )
            || onSegment( a, b, c ) || onSegment( a, b, d ) || onSegment( c, d, a ) || onSegment( c, d, b );
    }


    //A single fault typically produces several problems close together; report each area once.
    static cluster( problems, clusterDistance )
    {
        const clustered = [];
        for ( const p of problems )
        {
            const near = p.at && clustered.find( q => q.at && ( q.message === p.message ) && ( Math.hypot( q.at.x - p.at.x, q.at.y - p.at.y ) < clusterDistance ) );
            if ( ! near )
                clustered.push( p );
        }
        return clustered;
    }
}
