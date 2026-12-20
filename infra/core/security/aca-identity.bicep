param identityName string
param location string

resource webIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = {
  name: identityName
  location: location
}

output principalId string = webIdentity.properties.principalId
output clientId string = webIdentity.properties.clientId
