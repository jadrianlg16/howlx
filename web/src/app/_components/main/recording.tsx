"use client";

import { useState, useRef, useEffect } from "react";
import { PiRecordFill } from "react-icons/pi";
import { FaRegStopCircle } from "react-icons/fa";
import ToggleButton from "../toggleButton";
import { IoSparklesSharp } from "react-icons/io5";
import toast from "react-hot-toast";

interface Props {
    onUpload: (file: File) => void; // The parent will handle the actual POST request
    setUploading: (uploading: boolean) => void; // Function to set uploading state
}

const Recording = ({ onUpload, setUploading }: Props) => {
    const [recording, setRecording] = useState(false);
    const [downloadURL, setDownloadURL] = useState<string | null>(null);
    const [selected, setSelected] = useState<number>(1);
    const [captureVideo, setCaptureVideo] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    /** Set when the share picker handed back a stream carrying no audio track. */
    const [micOnlyWarning, setMicOnlyWarning] = useState(false);

    /**
     * Whether this device can share a screen at all.
     *
     * getDisplayMedia does not exist on iOS Safari or Android Chrome. Offering
     * "Micrófono y Dispositivo" there is offering a button that throws — and
     * on the primary device for this product, capturing an in-person call from
     * the microphone is the normal case, not the fallback. Resolved after
     * mount so the server and the first client render agree.
     */
    const [canShareScreen, setCanShareScreen] = useState(true);

    useEffect(() => {
        const supported =
            typeof navigator !== "undefined" &&
            typeof navigator.mediaDevices?.getDisplayMedia === "function";

        setCanShareScreen(supported);
        if (!supported) setSelected(2);
    }, []);

    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const chunksRef = useRef<Blob[]>([]);

    const handleAnalize = () => {
        if (file) {
            setUploading(true);
            onUpload(file);
            // setUploading(false);
            setDownloadURL(null);
            setFile(null);
            setCaptureVideo(false);
            setSelected(1);
        }
    }

    const startRecording = async () => {
        // Declared out here so the catch can release whatever was opened. The
        // microphone used to be acquired first and never stopped when
        // getDisplayMedia threw - which is precisely what happens when the
        // user closes the share picker - leaving the browser's recording
        // indicator lit with nothing recording.
        let micStream: MediaStream | null = null;
        let displayStream: MediaStream | null = null;
        let audioContext: AudioContext | null = null;

        setMicOnlyWarning(false);

        try {
            audioContext = new AudioContext();
            const destination = audioContext.createMediaStreamDestination();

            micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const micSource = audioContext.createMediaStreamSource(micStream);
            micSource.connect(destination);

            // A second MediaRecorder used to run over the microphone stream
            // here, filling micChunksRef, which nothing ever read. Removed.

            const combinedStream = new MediaStream();

            if (selected === 1) {
                displayStream = await navigator.mediaDevices.getDisplayMedia({
                    video: true,
                    audio: true,
                });

                const systemAudioTracks = displayStream.getAudioTracks();
                if (systemAudioTracks.length > 0) {
                    const systemSource = audioContext.createMediaStreamSource(displayStream);
                    systemSource.connect(destination);
                } else {
                    // Chrome only attaches system audio when the user ticks the
                    // share-audio box in the picker. Without it the recording
                    // captures one side of the call and the report reads as
                    // though the customer never spoke - and nothing said so.
                    setMicOnlyWarning(true);
                    toast(
                        "Solo se grabara tu microfono: la pantalla compartida no incluye audio. Detén la grabación y vuelve a compartir marcando la casilla de compartir audio para capturar ambos lados.",
                        { duration: 10000, icon: "\u26a0\ufe0f" },
                    );
                }

                if (captureVideo) {
                    displayStream.getVideoTracks().forEach((track) => {
                        combinedStream.addTrack(track);
                    });
                }
            }

            destination.stream.getAudioTracks().forEach((track) => {
                combinedStream.addTrack(track);
            });

            const mediaRecorder = new MediaRecorder(combinedStream);
            mediaRecorderRef.current = mediaRecorder;
            chunksRef.current = [];

            mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) chunksRef.current.push(e.data);
            };

            mediaRecorder.onstop = () => {
                // Use whatever container the browser actually produced. This
                // was hardcoded to "video/wav" — a type that is neither what
                // MediaRecorder emits (WebM/Opus in Chrome) nor audio at all,
                // so the analysis API received a video MIME type for audio
                // bytes and every in-browser recording failed on upload.
                const recordedType = mediaRecorder.mimeType || "audio/webm";
                const extension = recordedType.includes("ogg")
                    ? "ogg"
                    : recordedType.includes("mp4")
                      ? "mp4"
                      : "webm";

                const blob = new Blob(chunksRef.current, { type: recordedType });
                setDownloadURL(URL.createObjectURL(blob));

                const file = new File([blob], `recording.${extension}`, {
                    type: recordedType,
                    lastModified: Date.now()
                });

                setFile(file);

                displayStream?.getTracks().forEach((track) => track.stop());
                micStream?.getTracks().forEach((track) => track.stop());
                void audioContext?.close();
            };

            mediaRecorder.start();
            setRecording(true);
        } catch (error) {
            // Release everything that did open before the failure, or the
            // microphone stays live after a cancelled picker.
            micStream?.getTracks().forEach((track) => track.stop());
            displayStream?.getTracks().forEach((track) => track.stop());
            void audioContext?.close();
            setRecording(false);

            console.error("Error starting recording:", error);

            const cancelled =
                error instanceof DOMException &&
                (error.name === "NotAllowedError" || error.name === "AbortError");

            toast.error(
                cancelled
                    ? "Grabación cancelada: no se concedió acceso al micrófono o a la pantalla."
                    : `No se pudo iniciar la grabación: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    };


    const stopRecording = () => {
        mediaRecorderRef.current?.stop();
        setRecording(false);
    };

    return (
        <div className="flex flex-col items-center gap-4">

            {micOnlyWarning && (
                <div className="w-full rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    La pantalla que compartiste no trae audio, así que esta grabación
                    solo contiene tu micrófono. Vuelve a compartir marcando la casilla
                    de compartir audio para capturar también al cliente.
                </div>
            )}

            {canShareScreen ? (
                <div className="bg-bg-dark w-full flex flex-row items-center rounded-md p-1 mb-4">
                    <ToggleButton id={1} selected={selected === 1} setSelected={setSelected} label="Micrófono y Dispositivo"/>
                    <ToggleButton id={2} selected={selected === 2} setSelected={setSelected} label="Solo micrófono" />
                </div>
            ) : (
                <div className="w-full rounded-md bg-gray-50 border border-gray-200 p-3 mb-4 text-sm text-gray-600 text-center">
                    Grabando desde el micrófono. Este dispositivo no permite
                    compartir el audio del sistema.
                </div>
            )}

            {selected === 1 ? (
                <div className="flex flex-col gap-2 px-6">
                    <div>
                        Captura audio del micrófono y del sistema. Ideal para llamadas de Teams, Zoom, Meets, etc.
                    </div>
                    {!downloadURL && (
                        <div className="flex flex-row items-center gap-2 pb-7">
                            <input defaultChecked={captureVideo} type="checkbox" className="focus:bg-primary" onChange={(e) => setCaptureVideo(e.target.checked)} />
                            <label className="text-gray-500 text-sm">
                                Capturar video
                            </label>
                        </div>
                    )}
                </div>
            ) : (
                <div className="flex flex-col gap-2 px-6">
                    <div>
                        Captura audio solo del micrófono. Ideal para capturar llamadas en persona o por teléfono en altavoz.
                    </div>
                </div>
            )}

            {!downloadURL && (
                <button
                    onClick={recording ? stopRecording : startRecording}
                    className="py-2 px-4 bg-purple-500 text-white rounded-md hover:bg-purple-600 transition"
                >
                    {recording ? (
                        <div className="flex flex-row gap-2 items-center">
                            <FaRegStopCircle className="animate-pulse" />
                            <span className="ml-2"> Detener grabación </span>
                        </div>
                    ) : (
                        <div className="flex flex-row gap-2 items-center">
                            <PiRecordFill />
                            <span className="ml-2">Empezar grabación</span>
                        </div>
                    )}
                </button>
            )}


            {downloadURL && (
                <div className="flex flex-col items-center gap-4">
                    {captureVideo && selected === 1 ? (
                        <div className="flex flex-col items-center gap-2 px-5">
                            <video
                                src={downloadURL}
                                controls
                                className="mt-2 border border-gray-300 rounded"
                            />
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-2">
                            <audio
                                src={downloadURL}
                                controls
                                className="mt-2 max-w-lg rounded"
                            />
                        </div>
                    )}
                    <div className="flex flex-row gap-3 pt-4">
                        <button onClick={() => setDownloadURL(null)} className="py-2 px-4 bg-bg-dark text-gray-500 rounded-md hover:bg-bg-extradark transition flex flex-row items-center">
                            <span className=""> Repetir grabación </span>
                        </button>
                        <button onClick={handleAnalize} className="py-2 px-4 bg-purple-500 text-white rounded-md hover:bg-purple-600 transition flex flex-row items-center">
                            <IoSparklesSharp />
                            <span className="ml-2"> Analizar llamada </span>
                        </button>
                    </div>
                </div>

            )}

        </div>
    );
};

export default Recording;
