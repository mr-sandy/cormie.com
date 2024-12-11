<template>
  <div class="min-h-screen bg-gray-100 flex items-center justify-center">
    <div class="bg-white p-8 rounded-xl shadow-md w-96">
      <h1 class="text-2xl font-bold mb-6 text-center">Lambda Calculator</h1>
      
      <div class="space-y-4">
        <div>
          <label class="block text-sm font-medium text-gray-700">Number 1</label>
          <input 
            v-model.number="num1" 
            type="number" 
            class="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-300 focus:ring focus:ring-indigo-200 focus:ring-opacity-50"
            placeholder="Enter first number"
          />
        </div>
        
        <div>
          <label class="block text-sm font-medium text-gray-700">Number 2</label>
          <input 
            v-model.number="num2" 
            type="number" 
            class="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-300 focus:ring focus:ring-indigo-200 focus:ring-opacity-50"
            placeholder="Enter second number"
          />
        </div>
        
        <button 
          @click="calculateSum" 
          :disabled="isLoading"
          class="w-full bg-indigo-600 text-white py-2 rounded-md hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
        >
          {{ isLoading ? 'Calculating...' : 'Calculate Sum' }}
        </button>
        
        <div 
          v-if="result !== null" 
          class="mt-4 p-4 bg-green-50 border border-green-200 rounded-md text-center"
        >
          <p class="text-green-800">
            Sum: <span class="font-bold">{{ result }}</span>
          </p>
          <p class="text-sm text-green-600">{{ resultMessage }}</p>
        </div>
        
        <div 
          v-if="error" 
          class="mt-4 p-4 bg-red-50 border border-red-200 rounded-md text-center"
        >
          <p class="text-red-800">{{ error }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import axios from 'axios'

// Environment variable for API endpoint
const API_ENDPOINT = import.meta.env.VITE_API_ENDPOINT || 'https://your-api-gateway-endpoint.com/api/calculator/add'

// Reactive state variables
const num1 = ref<number | null>(null)
const num2 = ref<number | null>(null)
const result = ref<number | null>(null)
const resultMessage = ref<string>('')
const isLoading = ref<boolean>(false)
const error = ref<string | null>(null)

// Calculate sum method
const calculateSum = async () => {
  // Reset previous state
  result.value = null
  resultMessage.value = ''
  error.value = null

  // Validate inputs
  if (num1.value === null || num2.value === null) {
    error.value = 'Please enter both numbers'
    return
  }

  isLoading.value = true

  try {
    const response = await axios.post(API_ENDPOINT, {
      num1: num1.value,
      num2: num2.value
    })

    result.value = response.data.sum
    resultMessage.value = response.data.message
  } catch (err) {
    error.value = 'Failed to calculate sum. Please try again.'
    console.error('Calculation error:', err)
  } finally {
    isLoading.value = false
  }
}
</script>
A