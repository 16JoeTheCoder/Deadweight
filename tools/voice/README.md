Needs ffmpeg with libmp3lame, and Python with `pip install kokoro-onnx==0.7.0` (use a venv outside the repo).
Get `kokoro-v1.0.fp16.onnx` and `voices-v1.0.bin` from github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0 into a folder outside the repo.
Run `nice -n 19 python tools/voice/build.py THAT_FOLDER`; it writes client/public/assets/voice/ and prints length, peak and loudness of every clip.
