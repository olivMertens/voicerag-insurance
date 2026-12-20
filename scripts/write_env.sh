#!/bin/bash

# Define the .env file path
ENV_FILE_PATH="app/backend/.env"

# Clear the contents of the .env file
> $ENV_FILE_PATH

get_azd_value() {
	name="$1"
	value="$(azd env get-value "$name" 2>/dev/null)"
	if [ -z "$value" ] || echo "$value" | grep -q '^ERROR:'; then
		echo "Missing azd env value: $name" >&2
		exit 1
	fi
	printf '%s' "$value"
}

# Append new values to the .env file
echo "AZURE_OPENAI_ENDPOINT=$(get_azd_value AZURE_OPENAI_ENDPOINT)" >> $ENV_FILE_PATH
echo "AZURE_OPENAI_REALTIME_DEPLOYMENT=$(get_azd_value AZURE_OPENAI_REALTIME_DEPLOYMENT)" >> $ENV_FILE_PATH
echo "AZURE_OPENAI_REALTIME_VOICE_CHOICE=$(get_azd_value AZURE_OPENAI_REALTIME_VOICE_CHOICE)" >> $ENV_FILE_PATH

# GPT-Audio deployment for text chat
audio_dep="$(azd env get-value AZURE_OPENAI_AUDIO_DEPLOYMENT 2>/dev/null || true)"
if [ -n "$audio_dep" ]; then echo "AZURE_OPENAI_AUDIO_DEPLOYMENT=$audio_dep" >> $ENV_FILE_PATH; fi
audio_ver="$(azd env get-value AZURE_OPENAI_AUDIO_API_VERSION 2>/dev/null || true)"
if [ -n "$audio_ver" ]; then echo "AZURE_OPENAI_AUDIO_API_VERSION=$audio_ver" >> $ENV_FILE_PATH; fi
api_key="$(azd env get-value AZURE_OPENAI_API_KEY 2>/dev/null || true)"
if [ -n "$api_key" ]; then echo "AZURE_OPENAI_API_KEY=$api_key" >> $ENV_FILE_PATH; fi
echo "AZURE_SEARCH_ENDPOINT=$(get_azd_value AZURE_SEARCH_ENDPOINT)" >> $ENV_FILE_PATH
echo "AZURE_SEARCH_INDEX=$(get_azd_value AZURE_SEARCH_INDEX)" >> $ENV_FILE_PATH
echo "AZURE_TENANT_ID=$(get_azd_value AZURE_TENANT_ID)" >> $ENV_FILE_PATH
echo "AZURE_SEARCH_SEMANTIC_CONFIGURATION=$(get_azd_value AZURE_SEARCH_SEMANTIC_CONFIGURATION)" >> $ENV_FILE_PATH
echo "AZURE_SEARCH_IDENTIFIER_FIELD=$(get_azd_value AZURE_SEARCH_IDENTIFIER_FIELD)" >> $ENV_FILE_PATH
echo "AZURE_SEARCH_CONTENT_FIELD=$(get_azd_value AZURE_SEARCH_CONTENT_FIELD)" >> $ENV_FILE_PATH
echo "AZURE_SEARCH_TITLE_FIELD=$(get_azd_value AZURE_SEARCH_TITLE_FIELD)" >> $ENV_FILE_PATH
echo "AZURE_SEARCH_EMBEDDING_FIELD=$(get_azd_value AZURE_SEARCH_EMBEDDING_FIELD)" >> $ENV_FILE_PATH
echo "AZURE_SEARCH_USE_VECTOR_QUERY=$(get_azd_value AZURE_SEARCH_USE_VECTOR_QUERY)" >> $ENV_FILE_PATH
api_endpoint="$(azd env get-value AZURE_API_ENDPOINT 2>/dev/null || true)"
if [ -z "$api_endpoint" ] || echo "$api_endpoint" | grep -q '^ERROR:'; then
	# Backward compatible with current IaC output naming
	api_endpoint="$(get_azd_value API_URI)"
fi
echo "AZURE_API_ENDPOINT=$api_endpoint" >> $ENV_FILE_PATH

# Customer demo data (MCP) and Voice Live
for name in INSURANCE_MCP_URL AZURE_VOICELIVE_ENDPOINT AZURE_VOICELIVE_MODEL AZURE_VOICELIVE_API_VERSION AZURE_OPENAI_REALTIME_DEPLOYMENTS SPEECH_RESOURCE_ID; do
	value="$(azd env get-value "$name" 2>/dev/null || true)"
	if [ -n "$value" ] && ! echo "$value" | grep -q '^ERROR:'; then
		echo "$name=$value" >> $ENV_FILE_PATH
	fi
done

# Speech / Avatar configuration
speech_region="$(azd env get-value SPEECH_REGION 2>/dev/null || true)"
speech_key="$(azd env get-value SPEECH_KEY 2>/dev/null || true)"
speech_endpoint="$(azd env get-value SPEECH_ENDPOINT 2>/dev/null || true)"
if [ -n "$speech_region" ]; then echo "SPEECH_REGION=$speech_region" >> $ENV_FILE_PATH; fi
if [ -n "$speech_key" ]; then echo "SPEECH_KEY=$speech_key" >> $ENV_FILE_PATH; fi
if [ -n "$speech_endpoint" ]; then echo "SPEECH_ENDPOINT=$speech_endpoint" >> $ENV_FILE_PATH; fi

echo "Generated $ENV_FILE_PATH with all env vars"
