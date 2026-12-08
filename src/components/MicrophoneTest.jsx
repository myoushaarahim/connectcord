
import { useEffect, useRef, useState } from "react";

function MicrophoneTest() {
  const [isActive, setIsActive] = useState(false);
  const [error, setError] = useState("");
  const streamRef = useRef(null);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  async function startMicrophone() {
    try {
      setError("");

      const audioStream =
        await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });

      streamRef.current = audioStream;
      setIsActive(true);
    } catch (err) {
      console.error("Microphone error:", err);
      setError(
        err.name === "NotAllowedError"
          ? "Microphone permission was denied."
          : "Could not access the microphone. Check your device and browser settings."
      );
    }
  }

  function stopMicrophone() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    setIsActive(false);
  }

  return (
    <div className="mic-test-box">
      <div className="mic-test-status">
        <span className={`mic-test-dot ${isActive ? "active" : ""}`} />
        <span>Status: {isActive ? "Microphone active" : "Microphone inactive"}</span>
      </div>

      {!isActive ? (
        <button type="button" className="secondary-button" onClick={startMicrophone}>
          Start Microphone <span>🎙</span>
        </button>
      ) : (
        <button type="button" className="secondary-button mic-stop-btn" onClick={stopMicrophone}>
          Stop Microphone <span>■</span>
        </button>
      )}

      {error && <p className="mic-test-error" role="alert">{error}</p>}
    </div>
  );
}

export default MicrophoneTest;