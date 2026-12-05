@echo off
rem Ouvre le bench des serveurs dans le navigateur ; fermer cette fenetre l arrete.
title Bench serveurs
node "%~dp0server.mjs"
pause
