cmake_minimum_required(VERSION 3.20)
project(ConnectorVCam LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
# CRT statique : la DLL est chargée par un service Windows, on évite toute dépendance d'exécution
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
add_compile_definitions(UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX)
add_compile_options(/W4 /permissive- /utf-8)

# DLL de la source caméra virtuelle
add_library(ConnectorVCam SHARED src/vcam.cpp src/vcam.def)
target_link_libraries(ConnectorVCam PRIVATE mfplat mfuuid ole32 advapi32 runtimeobject)

# Outil de création de la caméra (session)
add_executable(vcamctl tool/vcamctl.cpp)
target_link_libraries(vcamctl PRIVATE mfplat mfuuid mfsensorgroup ole32)

# Outil de vérification (liste MF + DirectShow, lecture d'images)
add_executable(vcamprobe tool/vcamprobe.cpp)
target_link_libraries(vcamprobe PRIVATE mfplat mfuuid mf mfreadwrite strmiids oleaut32 ole32)

set_target_properties(ConnectorVCam vcamctl vcamprobe PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin"
  LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")
