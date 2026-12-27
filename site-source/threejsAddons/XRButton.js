/**
 * A utility class for creating a button that starts an immersive WebXR
 * session: immersive-vr, or immersive-ar (passthrough) when GS's AR / VR
 * toggle asks for it (sessionInit.getMode).
 *
 * Usage:
 * document.body.appendChild( XRButton.createButton( renderer ) );
 *
 * GS extras on sessionInit (not passed to requestSession):
 *   getMode():  'immersive-vr' | 'immersive-ar', read on every click / label
 *               refresh (default 'immersive-vr').
 *   onSupport({ vr, ar }): called once both isSessionSupported() answers are in.
 *   onSessionMode(mode): called with the mode right before renderer.xr.setSession.
 *   onSessionError(err, mode): called when a button click fails to start a session.
 * button.gsRefreshMode() re-reads getMode() and updates the label.
 * button.gsSwitchTo(mode) ends the running session (if any) and requests
 *   `mode` right away, in the same user gesture (an XR controller select
 *   counts as one). Resolves once the new session is set; rejects with the
 *   requestSession error so the caller can fall back (one more tap).
 *
 * immersive-vr never receives AR-only session init (dom-overlay, hit-test,
 * anchors, camera-access, depth-sensing, light-estimation, plane-detection,
 * mesh-detection, or a domOverlay root). local-floor is optional so PCVR
 * runtimes that only grant 'local' can still start. If the first
 * requestSession rejects with NotSupportedError, the button retries once
 * with a minimal configuration.
 */
const AR_ONLY_FEATURES = [
	'anchors',
	'camera-access',
	'depth-sensing',
	'dom-overlay',
	'hit-test',
	'image-tracking',
	'light-estimation',
	'mesh-detection',
	'plane-detection'
];

function uniqueFeatures( list ) {

	const out = [];
	for ( const f of list || [] ) {

		if ( f && ! out.includes( f ) ) out.push( f );

	}
	return out;

}

function isArOnlyFeature( feature ) {

	return AR_ONLY_FEATURES.includes( feature );

}

function isNotSupportedError( err ) {

	return !! err && ( err.name === 'NotSupportedError' || /not supported/i.test( err.message || '' ) );

}

function sessionOptionsFor( mode, sessionInit, minimal ) {

	if ( minimal ) {

		return { optionalFeatures: [ 'local-floor' ] };

	}

	const extraReq = sessionInit.requiredFeatures || [];
	const extraOpt = sessionInit.optionalFeatures || [];

	if ( mode === 'immersive-vr' ) {

		// local-floor stays optional: some SteamVR / OpenXR runtimes reject a
		// required floor space even though they can start a plain VR session.
		const requiredFeatures = uniqueFeatures( extraReq.filter( ( f ) => f !== 'local-floor' && ! isArOnlyFeature( f ) ) );
		const optionalFeatures = uniqueFeatures( [
			'local-floor',
			'bounded-floor',
			'layers',
			...extraOpt.filter( ( f ) => ! isArOnlyFeature( f ) ),
			...extraReq.filter( ( f ) => f === 'local-floor' )
		] );
		const opts = { optionalFeatures };
		if ( requiredFeatures.length ) opts.requiredFeatures = requiredFeatures;
		return opts;

	}

	const requiredFeatures = uniqueFeatures( extraReq.filter( ( f ) => f !== 'dom-overlay' || sessionInit.domOverlay ) );
	const optionalFeatures = uniqueFeatures( [
		'local-floor',
		'layers',
		'bounded-floor',
		...extraOpt
	] );
	const opts = { optionalFeatures };
	if ( requiredFeatures.length ) opts.requiredFeatures = requiredFeatures;
	if ( sessionInit.domOverlay ) opts.domOverlay = sessionInit.domOverlay;
	if ( sessionInit.depthSensing ) opts.depthSensing = sessionInit.depthSensing;
	if ( sessionInit.trackedImages ) opts.trackedImages = sessionInit.trackedImages;
	return opts;

}

function sameOptions( a, b ) {

	return JSON.stringify( a ) === JSON.stringify( b );

}

class XRButton {

	/**
	 * Constructs a new XR button.
	 *
	 * @param {WebGLRenderer|WebGPURenderer} renderer - The renderer.
	 * @param {XRSessionInit} [sessionInit] - Optional session configuration
	 *   applied to the immersive-vr session.
	 * @return {HTMLElement} The button or an error message if
	 *   'immersive-vr' is not supported.
	 */
	static createButton( renderer, sessionInit = {} ) {

		const button = document.createElement( 'button' );
		const { getMode, onSupport, onSessionMode, onSessionError, ...requestInit } = sessionInit;
		sessionInit = requestInit;
		const support = { vr: false, ar: false };
		const wantedMode = () => {

			const m = typeof getMode === 'function' ? getMode() : 'immersive-vr';
			if ( m === 'immersive-ar' && support.ar ) return 'immersive-ar';
			if ( support.vr ) return 'immersive-vr';
			return support.ar ? 'immersive-ar' : 'immersive-vr';

		};
		const enterLabel = () => ( wantedMode() === 'immersive-ar' ? 'ENTER AR' : 'ENTER VR' );
		button.gsRefreshMode = function () {};
		button.gsSwitchTo = function () {

			return Promise.reject( new DOMException( 'WebXR is not available', 'NotSupportedError' ) );

		};

		function showEnterXR() {

			let currentSession = null;
			let currentMode = null;
			let requestInFlight = null;

			function clearSessionTracking() {

				currentSession = null;
				currentMode = null;
				button.textContent = enterLabel();

			}

			async function endSessionQuietly( session ) {

				if ( ! session || typeof session.end !== 'function' ) return;
				try {

					await session.end();

				} catch ( err ) {

					console.warn( 'XR session end after a failed start:', err );

				}

			}

			async function onSessionStarted( session ) {

				session.addEventListener( 'end', onSessionEnded );

				// Track the session before setSession so a second click cannot
				// call requestSession while this immersive session is live.
				currentSession = session;

				// Use 'local-floor' so the world origin sits at the real floor
				// (y=0 = ground). With plain 'local', the origin is wherever
				// the headset is at session start, which puts y=0 at eye level.
				// Fall back to 'local' when the runtime did not grant local-floor.
				const features = session.enabledFeatures;
				const floor = ! features || features.includes( 'local-floor' );
				if ( renderer.xr && renderer.xr.setReferenceSpaceType ) {

					renderer.xr.setReferenceSpaceType( floor ? 'local-floor' : 'local' );

				}

				if ( typeof onSessionMode === 'function' ) onSessionMode( currentMode );
				try {

					await renderer.xr.setSession( session );

				} catch ( err ) {

					session.removeEventListener( 'end', onSessionEnded );
					await endSessionQuietly( session );
					clearSessionTracking();
					throw err;

				}

				button.textContent = currentMode === 'immersive-ar' ? 'EXIT AR' : 'EXIT VR';

			}

			function onSessionEnded() {

				if ( currentSession ) currentSession.removeEventListener( 'end', onSessionEnded );

				clearSessionTracking();

			}

			async function requestSessionWithFallback( mode ) {

				const preferred = sessionOptionsFor( mode, sessionInit, false );
				try {

					return await navigator.xr.requestSession( mode, preferred );

				} catch ( err ) {

					const minimal = sessionOptionsFor( mode, sessionInit, true );
					if ( ! isNotSupportedError( err ) || sameOptions( preferred, minimal ) ) throw err;
					console.warn( 'XR session request failed (' + mode + '), retrying with a minimal configuration:', err );
					return await navigator.xr.requestSession( mode, minimal );

				}

			}

			//

			button.style.display = '';

			button.style.cursor = 'pointer';
			button.style.left = '50%';
			button.style.width = '';

			button.textContent = enterLabel();
			button.gsRefreshMode = function () {

				if ( currentSession === null ) button.textContent = enterLabel();

			};

			button.onmouseenter = function () {

				button.style.opacity = '1.0';

			};

			button.onmouseleave = function () {

				button.style.opacity = '0.5';

			};

			function startSession( mode ) {

				if ( requestInFlight ) return requestInFlight;

				currentMode = mode;
				requestInFlight = requestSessionWithFallback( mode ).then( onSessionStarted ).catch( function ( err ) {

					if ( currentSession === null ) currentMode = null;
					console.warn( 'XR session request failed (' + mode + '):', err );
					throw err;

				} ).finally( function () {

					requestInFlight = null;

				} );
				return requestInFlight;

			}

			button.onclick = function () {

				if ( requestInFlight ) return;

				if ( currentSession === null ) {

					const mode = wantedMode();
					startSession( mode ).catch( function ( err ) {

						if ( typeof onSessionError === 'function' ) onSessionError( err, mode );

					} );

				} else {

					currentSession.end();

				}

			};

			// Only one immersive session may run at a time and its mode is fixed
			// when it starts, so a VR -> AR switch is end() then requestSession().
			// requestSession is called as soon as end() resolves, still inside
			// the controller click's user activation.
			button.gsSwitchTo = async function ( mode ) {

				if ( mode === 'immersive-ar' ? ! support.ar : ! support.vr ) {

					throw new DOMException( mode + ' is not supported', 'NotSupportedError' );

				}
				if ( requestInFlight ) await requestInFlight.catch( function () {} );
				const s = currentSession;
				if ( s ) {

					if ( currentMode === mode ) return s;
					// Wait for the 'end' event itself: onSessionEnded and three.js's
					// own handler (registered earlier) have run by then.
					await new Promise( function ( resolve ) {

						s.addEventListener( 'end', resolve, { once: true } );
						s.end().catch( resolve );

					} );

				}
				await startSession( mode );
				return currentSession;

			};

		}

		function disableButton() {

			button.style.display = '';

			button.style.cursor = 'auto';
			button.style.left = '50%';
			button.style.width = '';

			button.onmouseenter = null;
			button.onmouseleave = null;

			button.onclick = null;

		}

		function showWebXRNotFound() {

			disableButton();

			button.textContent = 'VR NOT SUPPORTED';

		}

		function showXRNotAllowed( exception ) {

			disableButton();

			console.warn( 'Exception when trying to call xr.isSessionSupported', exception );

			button.textContent = 'VR NOT ALLOWED';

		}

		function stylizeElement( element ) {

			// Visuals mostly live in index.html (#XRButton) for responsive /
			// high-contrast mobile styles; keep only layout-critical inline bits.
			element.classList.add( 'xr-entry-btn' );
			element.style.position = 'fixed';
			element.style.bottom = '';
			element.style.padding = '';
			element.style.border = '';
			element.style.borderRadius = '';
			element.style.background = '#f4f4f8';
			element.style.color = '#12121a';
			element.style.font = '600 14px/1.2 -apple-system, BlinkMacSystemFont, sans-serif';
			element.style.textAlign = 'center';
			element.style.opacity = '1';
			element.style.outline = 'none';
			element.style.zIndex = '999';
			element.style.boxSizing = 'border-box';
			element.style.cursor = 'pointer';
			element.style.webkitTapHighlightColor = 'transparent';

		}

		if ( 'xr' in navigator ) {

			button.id = 'XRButton';
			button.style.display = 'none';

			stylizeElement( button );

			// Both modes are queried; the AR / VR toggle picks one (getMode).
			const ask = ( m ) => navigator.xr.isSessionSupported( m ).catch( function ( e ) {

				console.warn( 'isSessionSupported(' + m + ') failed', e );
				return false;

			} );
			Promise.all( [ ask( 'immersive-vr' ), ask( 'immersive-ar' ) ] ).then( function ( [ vr, ar ] ) {

				support.vr = !! vr;
				support.ar = !! ar;
				if ( typeof onSupport === 'function' ) onSupport( { ...support } );
				vr || ar ? showEnterXR() : showWebXRNotFound();

			} ).catch( showXRNotAllowed );

			return button;

		} else {

			const message = document.createElement( 'a' );

			if ( window.isSecureContext === false ) {

				message.href = document.location.href.replace( /^http:/, 'https:' );
				message.innerHTML = 'WEBXR NEEDS HTTPS';

			} else {

				message.href = 'https://immersiveweb.dev/';
				message.innerHTML = 'WEBXR NOT AVAILABLE';

			}

			message.style.left = '50%';
			message.style.width = '';
			message.style.textDecoration = 'none';

			stylizeElement( message );

			return message;

		}

	}

}

export { XRButton, sessionOptionsFor };
