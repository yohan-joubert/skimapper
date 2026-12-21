/** One GPS fix from the browser (also the Android WebView, which needs the location permission). */
export interface Fix {
  lat: number
  lon: number
  accuracyM: number
}

export function currentPosition(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error("This device can't share its location."))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracyM: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? 'Location is not allowed for this site.'
              : e.code === e.TIMEOUT
                ? 'Finding your position took too long.'
                : 'Your position is not available.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    )
  })
}
